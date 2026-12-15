/** Static build with no game server configured: rooms run inside the page against bots. */
export const OFFLINE = import.meta.env.VITE_OFFLINE === '1' && !import.meta.env.VITE_SERVER_URL;
