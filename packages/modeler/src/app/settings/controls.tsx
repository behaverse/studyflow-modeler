import { Switch } from '@headlessui/react';
import { settingsView as s } from '@modeler/app/settings/styles';

export function SectionHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div>
      <h2 className={s.sectionTitle}>{title}</h2>
      {description && <p className={s.sectionDescription}>{description}</p>}
    </div>
  );
}

export function Row({
  label,
  help,
  control,
}: {
  label: React.ReactNode;
  help?: React.ReactNode;
  control: React.ReactNode;
}) {
  return (
    <div className={s.row}>
      <div className={s.rowText}>
        <div className={s.rowLabel}>{label}</div>
        {help && <p className={s.rowHelp}>{help}</p>}
      </div>
      <div className={s.rowControl}>{control}</div>
    </div>
  );
}

export function ToggleControl({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Switch
      checked={checked}
      onChange={onChange}
      disabled={disabled}
      aria-label={label}
      className={`group ${s.switchTrack} ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
    >
      <span aria-hidden="true" className={s.switchThumb} />
    </Switch>
  );
}
