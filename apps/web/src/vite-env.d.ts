/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_REGIONAL_APP_URL_US?: string;
  readonly VITE_REGIONAL_APP_URL_EU?: string;
  readonly VITE_REGIONAL_APP_URL_UK?: string;
  readonly VITE_HEXCLAVE_PROJECT_ID?: string;
  readonly VITE_HEXCLAVE_PUBLISHABLE_CLIENT_KEY?: string;
  readonly VITE_GOOGLE_ANALYTICS_ID?: string;
  readonly VITE_MICROSOFT_CLARITY_ID?: string;
  readonly Google_Analytics?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
