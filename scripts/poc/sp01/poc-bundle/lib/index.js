/**
 * Host face of the isolated SP-01 PoC bundle (test infrastructure).
 *
 * The PoC is a browser-only extension: this row exists so the Web client-module
 * scan reads the package's dsh.client declaration from a bare-name loader row.
 * It registers nothing on the Host and must never be installed in production.
 *
 * @module dsh-fusion-sp01-poc
 */

/** No-op host plugin body. */
export function apply() {}
