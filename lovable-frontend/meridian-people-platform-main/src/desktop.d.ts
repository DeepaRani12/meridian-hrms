export {};

declare global {
  interface ImportMetaEnv {
    readonly VITE_DESKTOP_BUILD?: boolean;
  }

  interface Window {
    desktopInfo?: {
      isDesktop: true;
      platform: string;
      apiBaseUrl: string;
      configError?: string;
      openLogFolder: () => Promise<boolean>;
      reportDiagnostic: (entry: { kind: "component_mount" | "component_unmount"; component: "LoginPage" | "LoginForm" }) => void;
      requestApi: (request: {
        url: string;
        method: string;
        headers: Array<[string, string]>;
        body?: string | Uint8Array;
      }) => Promise<{
        status: number;
        statusText: string;
        headers: Array<[string, string]>;
        body?: Uint8Array;
      }>;
    };
  }
}
