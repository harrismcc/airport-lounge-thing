import { fetchReading, type Scraper } from "./scraper";

export function waitwhile(location: string): Scraper {
  return {
    provider: "waitwhile",
    externalId: location,
    async read(signal) {
      const url = `https://api.waitwhile.com/v2/public/locations/${encodeURIComponent(location)}`;
      const response = await fetchReading(url, { signal });
      const data: any = await response.json();
      return {
        reading: {
          open: data.isWaitlistOpen,
          full: data.isWaitlistFull,
          waiting: data.numWaiting,
          waitingParties: data.numWaiting,
          waitingGuests: data.numWaitingGuests,
          servingParties: data.numServing,
          servingGuests: data.numServingGuests,
          waitSeconds: data.wait,
          waitLowerSeconds: data.waitInterval?.lower,
          waitUpperSeconds: data.waitInterval?.upper,
          waitingPartiesBySize: data.numWaitingByPartySize,
          servingPartiesBySize: data.numServingByPartySize,
          waitSecondsByPartySize: data.waitByPartySize,
        },
      };
    },
  };
}
