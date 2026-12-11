/** The user's email, learned from a sign-in (a plugin's account section). The provenance this app writes names them. */
import { persisted, STORAGE_KEYS, stringCodec } from '@core/storage';

const userEmailStore = persisted<string>(STORAGE_KEYS.userEmail, stringCodec, '');

export function getStoredUserEmail(): string | undefined {
  return userEmailStore.peek();
}

export function setStoredUserEmail(email: string | undefined | null): void {
  if (!email) userEmailStore.clear();
  else userEmailStore.save(email);
}
