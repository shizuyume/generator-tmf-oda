// API base path of this app's TMF component (TMF620 Product Catalog Management v5).
export const TMF_BASE = '/tmf-api/productCatalogManagement/v5';
/** The language of the app. */
export const LANG: 'en' | 'id' = 'en';
/** Where one signs in with a password; null = that happens at the gateway in front of the app. */
export const SESSION: string | null = null;
/** Where the service says who the user is and what they may do; null = it does not. */
export const ACCESS: string | null = '/access';
