import type { AppMode } from './modes';

export type AuthSessionKind = 'authenticated' | 'guest';

export interface DojoAuthSession {
  kind: AuthSessionKind;
  userId: string;
  email: string | null;
  displayName: string;
  preferredInitialMode?: AppMode;
}
