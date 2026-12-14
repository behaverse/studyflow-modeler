/**
 * `npm run release` — the release, end to end, from this machine; nothing in CI writes to the repository.
 *
 * Picks the next version (`YY.M.N`: the month's counter climbs, or restarts at 1 in a new month; or pass one, e.g.
 * `npm run release -- 26.10.1`) and writes it to the root package.json (the repo's one version) and to every schema the
 * plugins ship, the core's included, as its `version`. Then typecheck, lint, the unit tests, the CLI and the desktop
 * app, every platform's binary, the tarballs with their checksums, and Formula/studyflow.rb from that same build (so
 * the checksums match). Only once all of that is done does it commit the version (amended into HEAD while origin has
 * not seen HEAD, else as `release YY.M.N` on top, so main is never rewritten), tag `vYY.M.N`, push, and create the
 * GitHub release with the tarballs and, as its notes, the subjects of the commits since the last release. A failure
 * anywhere before the commit puts the tree back as it was. Needs a clean tree on main, not behind origin, `bun` (a dev
 * dependency of the CLI), and `gh` logged in. The release's schemas go to behaverse/schemas when you run
 * `npm run release:schemas` (`release-schemas.mjs`).
 *
 * `--local`: keep the version, build the host platform only, and write a formula with file:// urls for a local
 * `brew install`; nothing touches git or GitHub.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { shippedSchemas, withVersion } from './schemas.mjs';

const cliDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(cliDir, '../..');
const outDir = resolve(cliDir, 'dist/release');
const repo = process.env.STUDYFLOW_REPO ?? 'behaverse/studyflow-modeler';
const local = process.argv.includes('--local');

const raw = (command, args) => execFileSync(command, args, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const out = (command, args) => raw(command, args).trim();
const sh = (command, args, cwd = repoDir) => execFileSync(command, args, { cwd, stdio: 'inherit' });
const works = (command, args) => { try { execFileSync(command, args, { stdio: 'ignore' }); return true; } catch { return false; } };
const fail = (message) => { console.error(message); process.exit(1); };

/* Preconditions, before anything is written. */
if (!works('bun', ['--version'])) fail('bun is missing: `npm install` (it is a dev dependency of the CLI).');
if (!local) {
  if (out('git', ['branch', '--show-current']) !== 'main') fail('Release from main.');
  // The binaries are built from the working tree, so anything uncommitted would ship untagged.
  if (raw('git', ['status', '--porcelain']).trim()) fail('Commit or stash first: the release commits only what it writes.');
  if (!works('gh', ['auth', 'status'])) fail('gh is not logged in (`gh auth login`).');
  // origin/main decides below whether HEAD is still only here, so it must be fresh.
  sh('git', ['fetch', '--quiet', 'origin', 'main']);
  if (out('git', ['rev-list', '--count', 'HEAD..origin/main']) !== '0') fail('origin/main has commits main lacks: pull first.');
}

/* The version. YY.M.N, purely numeric: Homebrew scans it from the release url and orders it right; a suffix like
 * -dev2 makes it read "64" out of "arm64" and rank that above every real version. */
const current = JSON.parse(readFileSync(resolve(repoDir, 'package.json'), 'utf8')).version;
const now = new Date();
const month = `${now.getFullYear() % 100}.${now.getMonth() + 1}`;
const requested = process.argv.slice(2).find((arg) => /^\d{2}\.\d{1,2}\.\d+$/.test(arg));
const next = requested ?? (current.startsWith(`${month}.`) ? `${month}.${Number(current.split('.')[2]) + 1}` : `${month}.1`);
const version = local ? current : next;
const tag = `v${version}`;
if (!local && (out('git', ['tag', '-l', tag]) || out('git', ['ls-remote', '--tags', 'origin', tag]))) fail(`${tag} exists already.`);

/** Bun's cross-compilation targets, and what we call them in an asset name. */
const PLATFORMS = [
  { slug: 'darwin-arm64', bunTarget: 'bun-darwin-arm64', macho: true },
  { slug: 'darwin-x64', bunTarget: 'bun-darwin-x64', macho: true },
  { slug: 'linux-x64', bunTarget: 'bun-linux-x64', macho: false },
  { slug: 'linux-arm64', bunTarget: 'bun-linux-arm64', macho: false },
];
const platforms = local ? PLATFORMS.filter((p) => p.slug === `${process.platform}-${process.arch}`) : PLATFORMS;

// `studyflow run --runtime local` runs the plugins: every plugin's `runtimes.local`, each read from its SKILL.md, and
// the runner SDK they import (the local runtime itself is in the binary). Browser modules, examples, and tests stay out.
const pluginsDir = resolve(repoDir, 'plugins');
const sdkDir = resolve(repoDir, 'packages', 'runtime-local', 'python');
const SKIPPED = new Set(['browser', 'examples', 'tests', 'node_modules', '__pycache__']);
const shipped = (src) => !relative(pluginsDir, src).split(sep).some((part) => SKIPPED.has(part) || part.startsWith('.'));

const urlFor = (asset) => (local ? `file://${resolve(outDir, asset)}` : `https://github.com/${repo}/releases/download/${tag}/${asset}`);
const blockFor = (assets, slug, indent) => {
  const found = assets.find((a) => a.slug === slug);
  if (!found) return `${indent}# ${slug}: not built in this run`;
  return `${indent}url "${urlFor(found.asset)}"\n${indent}sha256 "${found.sha256}"`;
};

// This repository is the tap: Homebrew reads `Formula/studyflow.rb` from its default branch.
const formulaFor = (assets) => `# Generated by packages/cli/scripts/release.mjs — do not edit by hand.
class Studyflow < Formula
  desc "Command-line tool and desktop app for studyflow diagrams"
  homepage "https://github.com/${repo}"
${local
    ? `  version "${version}" # a file:// url gives the scanner nothing to read the version from`
    : `  # No \`version\`: Homebrew scans ${version} out of the release url, and audit calls a second copy redundant.`}
  license "MIT"
  # \`studyflow run --runtime local\` drives the plugins in libexec with uv.
  depends_on "uv"

  on_macos do
    on_arm do
${blockFor(assets, 'darwin-arm64', '      ')}
    end
    on_intel do
${blockFor(assets, 'darwin-x64', '      ')}
    end
  end

  on_linux do
    on_arm do
${blockFor(assets, 'linux-arm64', '      ')}
    end
    on_intel do
${blockFor(assets, 'linux-x64', '      ')}
    end
  end

  def install
    bin.install "studyflow"
    # The plugins, found from bin/studyflow as ../libexec/plugins, and the runner SDK they import, as ../libexec/sdk.
    libexec.install "plugins"
    libexec.install "sdk"
    # The desktop app, served by \`studyflow ui\` from ../libexec/ui.
    libexec.install "ui"
  end

  test do
    (testpath/"minimal.studyflow").write <<~YAML
      id: brew_test
      definitions:
        targetNamespace: http://bpmn.io/schema/bpmn
      Brew_Test:
        type: bpmn:Process
        name: Brew test
        flowElements:
          Start:
            type: bpmn:StartEvent
          Done:
            type: bpmn:EndEvent
    YAML
    assert_match version.to_s, shell_output("#{bin}/studyflow --version")
    assert_match "OK", shell_output("#{bin}/studyflow validate #{testpath}/minimal.studyflow")
    assert_match "Brew test", shell_output("#{bin}/studyflow info #{testpath}/minimal.studyflow")
    port = free_port
    pid = spawn bin/"studyflow", "ui", "--no-open", "--port", port.to_s, testpath/"minimal.studyflow"
    sleep 2
    assert_match "Studyflow", shell_output("curl -s http://127.0.0.1:#{port}/app")
    assert_match "Brew test", shell_output("curl -s http://127.0.0.1:#{port}/recent/0/minimal.studyflow")
  ensure
    Process.kill("TERM", pid) if pid
  end
end
`;

// The schemas the plugins ship, with the release's version, read before anything is written.
const schemas = (() => {
  try { return local ? [] : withVersion(shippedSchemas(pluginsDir), version); } catch (err) { return fail(err.message); }
})();

/* Everything from here writes. A failure puts the tree back and stops before any commit. */
const RELEASE_FILES = ['package.json', 'package-lock.json', 'Formula/studyflow.rb', ...schemas.map(({ path }) => relative(repoDir, path))];
try {
  if (!local) sh('npm', ['version', version, '--no-git-tag-version']);
  for (const { path, text } of schemas) writeFileSync(path, text);
  sh('npm', ['run', 'typecheck']);
  sh('npm', ['run', 'lint']);
  sh('npm', ['run', 'test:unit']);
  sh('npm', ['run', 'build']);  // the CLI, and the desktop app's ui (the modeler and the browser runner, the webapp's own build) into dist/

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const assets = [];
  for (const { slug, bunTarget, macho } of platforms) {
    const stage = resolve(outDir, slug);
    mkdirSync(stage, { recursive: true });
    sh('bun', [
      'build', 'dist/studyflow.mjs',
      '--compile',
      `--target=${bunTarget}`,
      // `convert --modeler` drives a browser; playwright stays a repo-workspace import that fails with an explanation.
      '--external', '@playwright/test',
      `--outfile=${resolve(stage, 'studyflow')}`,
    ], cliDir);
    if (macho && process.platform === 'darwin') sh('codesign', ['--force', '--sign', '-', resolve(stage, 'studyflow')]);
    cpSync(pluginsDir, resolve(stage, 'plugins'), { recursive: true, filter: (src) => src === pluginsDir || shipped(src) });
    cpSync(sdkDir, resolve(stage, 'sdk'), { recursive: true, filter: (src) => !/(^|\/)(test_[^/]*\.py|__pycache__)$/.test(src) });
    cpSync(resolve(repoDir, 'dist'), resolve(stage, 'ui'), { recursive: true });
    copyFileSync(resolve(repoDir, 'LICENSE'), resolve(stage, 'LICENSE'));

    const asset = `studyflow-${version}-${slug}.tar.gz`;
    sh('tar', ['-czf', resolve(outDir, asset), '-C', stage, 'studyflow', 'plugins', 'sdk', 'ui', 'LICENSE']);
    rmSync(stage, { recursive: true, force: true });
    const sha256 = createHash('sha256').update(readFileSync(resolve(outDir, asset))).digest('hex');
    writeFileSync(resolve(outDir, `${asset}.sha256`), `${sha256}  ${asset}\n`);
    assets.push({ slug, asset, sha256 });
    console.log(`${asset}  ${sha256}`);
  }

  const formula = formulaFor(assets);
  writeFileSync(resolve(outDir, 'studyflow.rb'), formula);
  if (local) {
    console.log(`\nLocal formula (file:// url) written. Test:`);
    console.log('  brew tap-new --no-git local/studyflow-dev   # once');
    console.log(`  cp ${resolve(outDir, 'studyflow.rb')} "$(brew --repository)/Library/Taps/local/homebrew-studyflow-dev/Formula/"`);
    console.log('  brew install local/studyflow-dev/studyflow');
    console.log('  brew test local/studyflow-dev/studyflow && brew uninstall studyflow');
    process.exit(0);
  }
  writeFileSync(resolve(repoDir, 'Formula/studyflow.rb'), formula);
} catch (err) {
  if (!local) sh('git', ['checkout', '--', ...RELEASE_FILES]);
  fail(`\nRelease ${version} aborted before any commit: ${err.message}`);
}

const assetFiles = platforms.flatMap(({ slug }) => [`studyflow-${version}-${slug}.tar.gz`, `studyflow-${version}-${slug}.tar.gz.sha256`]).map((a) => resolve(outDir, a));
sh('git', ['add', ...RELEASE_FILES]);
// An unpushed HEAD takes the release files itself; amending a pushed one would rewrite main, so that gets its own commit.
const unpushed = out('git', ['rev-list', '--count', 'origin/main..HEAD']) !== '0';
sh('git', unpushed ? ['commit', '--amend', '--no-edit'] : ['commit', '-m', `release ${version}`]);
sh('git', ['tag', tag]);
sh('git', ['push', 'origin', 'main', tag]);
// The notes: a line per commit since the last release, leaving out the `release YY.M.N` ones that say only the version.
// GitHub drops a `<name>` outside backticks as an HTML tag, so those `<` are escaped; the blank line after the list
// keeps the compare link --generate-notes appends out of its last item.
const previous = out('git', ['describe', '--tags', '--abbrev=0', `${tag}^`]);
const shown = (subject) => subject.split('`').map((part, i) => (i % 2 ? part : part.replaceAll('<', '&lt;'))).join('`');
const notes = out('git', ['log', '--format=%s', `${previous}..${tag}`]).split('\n')
  .filter((subject) => subject && !/^release \d+\.\d+\.\d+$/.test(subject))
  .map((subject) => `- ${shown(subject)}\n`).join('');
sh('gh', ['release', 'create', tag, '--title', tag, '--notes', notes, '--generate-notes', '--verify-tag', ...assetFiles]);
console.log(`\n${tag} is out. Users: brew upgrade studyflow (or the install lines in the README).`);
console.log(`Its schemas go to behaverse/schemas when you run \`npm run release:schemas\`.`);
