/** The preview server's port in this tier. */
export const CLIENT_PORT = 4175;

/**
 * The one origin the throwaway instance offers cookie sessions to. The cookie is SameSite=Strict
 * and the instance answers on 127.0.0.1, so the page has to be on 127.0.0.1 too; the tier's
 * default, localhost, is another site and stays on header tokens.
 */
export const COOKIE_ORIGIN = `http://127.0.0.1:${CLIENT_PORT}`;
