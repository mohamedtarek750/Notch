/** NEXT_PUBLIC variables are fixed when Next builds the browser bundle. */
export function isLiveMode(): boolean {
  return process.env.NEXT_PUBLIC_API_MODE === "live";
}
