import type { Scraper } from "./scraper";

export function waitwhile(location: string): Scraper {
  return {
    provider: "waitwhile",
    externalId: location,
    async read(request) {
      const url = `https://api.waitwhile.com/v2/public/locations/${encodeURIComponent(location)}`;
      const response = await request(url);
      const data: any = await response.json();
      // -1 means no estimate, e.g. when the waitlist is too long to predict.
      const known = (seconds?: number) => seconds === -1 ? undefined : seconds;
      return {
        reading: {
          open: data.isWaitlistOpen,
          full: data.isWaitlistFull,
          waiting: data.numWaiting,
          waitingParties: data.numWaiting,
          waitingGuests: data.numWaitingGuests,
          servingParties: data.numServing,
          servingGuests: data.numServingGuests,
          waitSeconds: known(data.wait),
          waitLowerSeconds: known(data.waitInterval?.lower),
          waitUpperSeconds: known(data.waitInterval?.upper),
          waitingPartiesBySize: data.numWaitingByPartySize,
          servingPartiesBySize: data.numServingByPartySize,
          waitSecondsByPartySize: data.waitByPartySize &&
            Object.fromEntries(Object.entries(data.waitByPartySize).filter(([, seconds]) => seconds !== -1)),
        },
      };
    },
  };
}
