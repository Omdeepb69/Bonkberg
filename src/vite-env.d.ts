/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_TEST_HOOKS?: string;
  /** wss:// URL of the game server when the page is hosted elsewhere (GitHub Pages) */
  readonly VITE_SERVER_URL?: string;
  /** "1" for a static build with no server: rooms run in the page against bots */
  readonly VITE_OFFLINE?: string;
}
