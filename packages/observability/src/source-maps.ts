/** Everything up to the files Next.js compiled, in a URL of the browser or a path of the server. */
const COMPILED = /^.*[._]next\/(?=(?:static|server)\/)/;

/**
 * Names a compiled file as `scripts/collect-source-maps.ts` names its map, whatever the domain, the
 * prefix of the zone or the folder of the image. Other files keep their name.
 */
export const compiledFile = (file: string) => file.replace(COMPILED, "app:///dist/");
