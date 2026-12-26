// API base path of this app's service (JAHRA Talent Management Platform).
export const TMF_BASE = '/tmf-api/jahraTalentManagement/v1';
/** The language of the app. */
export const LANG: 'en' | 'id' = 'id';
/** Where one signs in with a password; null = that happens at the gateway in front of the app. */
export const SESSION: string | null = '/session';
/** Where the service says who the user is and what they may do; null = it does not. */
export const ACCESS: string | null = '/access';
