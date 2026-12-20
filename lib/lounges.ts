// Every lounge waitlist on WaitWell, found by scanning site IDs (see LEARNINGS.md).
// Each site has one queue, and its ID is not always the site's location number.
// Time zones come from each site's client/state Location.TimeZone.

export interface Lounge {
  siteId: number;
  queueId: number;
  /** IATA code, or null when unknown. */
  airport: string | null;
  name: string;
  timeZone: string;
}

export const OAK: Lounge = { siteId: 409810, queueId: 10, airport: "OAK", name: "Escape Lounge OAK", timeZone: "America/Los_Angeles" };

export const LOUNGES: Lounge[] = [
  // CAVU US (Escape Lounges)
  { siteId: 409804, queueId: 4, airport: "BDL", name: "Escape Lounge BDL", timeZone: "America/New_York" },
  { siteId: 409805, queueId: 5, airport: "CVG", name: "Escape Lounge CVG", timeZone: "America/New_York" },
  { siteId: 409806, queueId: 6, airport: "CMH", name: "Escape Lounge CMH", timeZone: "America/New_York" },
  { siteId: 409807, queueId: 7, airport: "FLL", name: "Escape Lounge FLL", timeZone: "America/New_York" },
  { siteId: 409808, queueId: 26, airport: "GSP", name: "Escape Lounge GSP", timeZone: "America/New_York" },
  { siteId: 409809, queueId: 9, airport: "MSP", name: "Escape Lounge MSP", timeZone: "America/Chicago" },
  OAK,
  { siteId: 409811, queueId: 11, airport: "PBI", name: "Escape Lounge PBI", timeZone: "America/New_York" },
  { siteId: 409812, queueId: 12, airport: "PHX", name: "Escape Lounge PHX T3", timeZone: "America/Phoenix" },
  { siteId: 409813, queueId: 13, airport: "PHX", name: "Escape Lounge PHX T4", timeZone: "America/Phoenix" },
  { siteId: 409814, queueId: 14, airport: "RNO", name: "Escape Lounge RNO", timeZone: "America/Los_Angeles" },
  { siteId: 409815, queueId: 15, airport: "PVD", name: "Escape Lounge PVD", timeZone: "America/New_York" },
  { siteId: 409816, queueId: 16, airport: "SMF", name: "Escape Lounge SMF A", timeZone: "America/Los_Angeles" },
  { siteId: 409817, queueId: 17, airport: "SMF", name: "Escape Lounge SMF B", timeZone: "America/Los_Angeles" },
  { siteId: 409818, queueId: 18, airport: "SYR", name: "Escape Lounge SYR", timeZone: "America/New_York" },
  { siteId: 409825, queueId: 27, airport: "TUL", name: "Escape Lounge TUL", timeZone: "America/Chicago" },
  { siteId: 409826, queueId: 28, airport: "XNA", name: "Escape Lounge XNA", timeZone: "America/Chicago" },
  // WaitWell says America/Chicago, which is wrong for San Juan.
  { siteId: 409827, queueId: 29, airport: "SJU", name: "Escape Lounge SJU", timeZone: "America/Puerto_Rico" },
  { siteId: 409828, queueId: 30, airport: "MCI", name: "Escape Lounge MCI", timeZone: "America/Chicago" },
  { siteId: 409829, queueId: 31, airport: "PDX", name: "Escape Lounge PDX", timeZone: "America/Los_Angeles" },
  // CAVU UK
  { siteId: 419401, queueId: 1, airport: "BRS", name: "Escape Lounge BRS", timeZone: "Europe/London" },
  { siteId: 419402, queueId: 2, airport: "EMA", name: "Escape Lounge EMA", timeZone: "Europe/London" },
  { siteId: 419403, queueId: 3, airport: "MAN", name: "Escape Lounge MAN T1", timeZone: "Europe/London" },
  { siteId: 419404, queueId: 4, airport: "MAN", name: "Escape Lounge MAN T2", timeZone: "Europe/London" },
  { siteId: 419405, queueId: 5, airport: "MAN", name: "Escape Lounge MAN T3", timeZone: "Europe/London" },
  { siteId: 419406, queueId: 6, airport: "STN", name: "Escape Lounge STN", timeZone: "Europe/London" },
  { siteId: 419408, queueId: 9, airport: "EDI", name: "Escape Lounge EDI", timeZone: "Europe/Dublin" },
  { siteId: 419409, queueId: 11, airport: "BRS", name: "Essence Lounge BRS", timeZone: "Europe/London" },
  // WaitWell gives no address for this one.
  { siteId: 419410, queueId: 12, airport: null, name: "The Executive", timeZone: "Europe/London" },
  // CAVU AU
  { siteId: 423201, queueId: 1, airport: "BNE", name: "Escape Lounge BNE", timeZone: "Australia/Brisbane" },
  { siteId: 423202, queueId: 3, airport: "CNS", name: "Escape Lounge CNS", timeZone: "Australia/Brisbane" },
  // Plaza Premium
  { siteId: 432501, queueId: 1, airport: "MCO", name: "Plaza Premium Lounge MCO", timeZone: "America/New_York" },
];

// Lounge waitlists on Waitwhile (see LEARNINGS.md). Site IDs are ours, negative so they
// can't collide with WaitWell's, and stored with every reading: never reuse or renumber one.
// Time zones are set by hand because Waitwhile's are often wrong (e.g. Capital One JFK says Los Angeles).
// Skipped: non-lounge queues (amenity, cheesemonger, shower, store), the-club-sjc-a8 (404),
// lga-capitalone (waitlist off), and Alaska's inactive ANC copies.

export interface WaitwhileLounge {
  siteId: number;
  /** Waitwhile location short name. */
  slug: string;
  airport: string;
  name: string;
  timeZone: string;
}

export const WAITWHILE_LOUNGES: WaitwhileLounge[] = [
  // The Club
  { siteId: -1, slug: "the-club-sfo", airport: "SFO", name: "The Club SFO", timeZone: "America/Los_Angeles" },
  { siteId: -2, slug: "the-club-atl", airport: "ATL", name: "The Club ATL", timeZone: "America/New_York" },
  { siteId: -3, slug: "the-club-bos", airport: "BOS", name: "The Club BOS", timeZone: "America/New_York" },
  { siteId: -4, slug: "the-club-buf", airport: "BUF", name: "The Club BUF", timeZone: "America/New_York" },
  { siteId: -5, slug: "the-club-bwi", airport: "BWI", name: "The Club BWI", timeZone: "America/New_York" },
  { siteId: -6, slug: "the-club-chs", airport: "CHS", name: "The Club CHS", timeZone: "America/New_York" },
  { siteId: -7, slug: "the-club-cle", airport: "CLE", name: "The Club CLE", timeZone: "America/New_York" },
  { siteId: -8, slug: "the-club-clt", airport: "CLT", name: "The Club CLT", timeZone: "America/New_York" },
  { siteId: -9, slug: "the-club-cvg", airport: "CVG", name: "The Club CVG", timeZone: "America/New_York" },
  { siteId: -10, slug: "the-club-dfw", airport: "DFW", name: "The Club DFW", timeZone: "America/Chicago" },
  { siteId: -11, slug: "the-club-grr", airport: "GRR", name: "The Club GRR", timeZone: "America/Detroit" },
  { siteId: -12, slug: "the-club-las-t1", airport: "LAS", name: "The Club LAS T1", timeZone: "America/Los_Angeles" },
  { siteId: -13, slug: "the-club-las-t3", airport: "LAS", name: "The Club LAS T3", timeZone: "America/Los_Angeles" },
  { siteId: -14, slug: "the-club-mco-a1", airport: "MCO", name: "The Club MCO A1", timeZone: "America/New_York" },
  { siteId: -15, slug: "the-club-mco-a4", airport: "MCO", name: "The Club MCO A4", timeZone: "America/New_York" },
  { siteId: -16, slug: "the-club-mdw", airport: "MDW", name: "The Club MDW", timeZone: "America/Chicago" },
  { siteId: -17, slug: "the-club-msy", airport: "MSY", name: "The Club MSY", timeZone: "America/Chicago" },
  { siteId: -18, slug: "the-club-pit", airport: "PIT", name: "The Club PIT", timeZone: "America/New_York" },
  { siteId: -19, slug: "the-club-sea-a", airport: "SEA", name: "The Club SEA A", timeZone: "America/Los_Angeles" },
  { siteId: -20, slug: "the-club-sea-s", airport: "SEA", name: "The Club SEA S", timeZone: "America/Los_Angeles" },
  { siteId: -21, slug: "the-club-sjc-a15", airport: "SJC", name: "The Club SJC A15", timeZone: "America/Los_Angeles" },
  { siteId: -22, slug: "connectalounge", airport: "BNA", name: "Connecta Lounge BNA", timeZone: "America/Chicago" },
  // Alaska Lounge
  { siteId: -23, slug: "alaskaloungeanc", airport: "ANC", name: "Alaska Lounge ANC", timeZone: "America/Anchorage" },
  { siteId: -24, slug: "alaskaloungejfk", airport: "JFK", name: "Alaska Lounge JFK", timeZone: "America/New_York" },
  { siteId: -25, slug: "alaskaloungelax", airport: "LAX", name: "Alaska Lounge LAX", timeZone: "America/Los_Angeles" },
  { siteId: -26, slug: "alaskaloungepdx", airport: "PDX", name: "Alaska Lounge PDX", timeZone: "America/Los_Angeles" },
  { siteId: -27, slug: "seac1", airport: "SEA", name: "Alaska Lounge SEA C", timeZone: "America/Los_Angeles" },
  { siteId: -28, slug: "sead1", airport: "SEA", name: "Alaska Lounge SEA D", timeZone: "America/Los_Angeles" },
  { siteId: -29, slug: "sean13", airport: "SEA", name: "Alaska Lounge SEA N", timeZone: "America/Los_Angeles" },
  { siteId: -30, slug: "sfo12", airport: "SFO", name: "Alaska Lounge SFO", timeZone: "America/Los_Angeles" },
  // Capital One
  { siteId: -31, slug: "den-capitalonelounge", airport: "DEN", name: "Capital One Lounge DEN", timeZone: "America/Denver" },
  { siteId: -32, slug: "dfw-capitalonelounge", airport: "DFW", name: "Capital One Lounge DFW", timeZone: "America/Chicago" },
  { siteId: -33, slug: "jfk-capitalonelounge", airport: "JFK", name: "Capital One Lounge JFK", timeZone: "America/New_York" },
  { siteId: -34, slug: "tav-iad", airport: "IAD", name: "Capital One Lounge IAD", timeZone: "America/New_York" },
  { siteId: -35, slug: "dca-capitalone", airport: "DCA", name: "Capital One Landing DCA", timeZone: "America/New_York" },
  // Plaza Premium
  { siteId: -36, slug: "plazapremiumloungete0934", airport: "DFW", name: "Plaza Premium Lounge DFW D", timeZone: "America/Chicago" },
  { siteId: -37, slug: "plazapremiumdfw", airport: "DFW", name: "Plaza Premium Lounge DFW E", timeZone: "America/Chicago" },
  { siteId: -38, slug: "yyzt1domesticdepartu", airport: "YYZ", name: "Plaza Premium Lounge YYZ T1 Domestic", timeZone: "America/Toronto" },
  { siteId: -39, slug: "yyzt1ustransborderde", airport: "YYZ", name: "Plaza Premium Lounge YYZ T1 Transborder", timeZone: "America/Toronto" },
  { siteId: -40, slug: "yyzterminal3internat", airport: "YYZ", name: "Plaza Premium Lounge YYZ T3 International", timeZone: "America/Toronto" },
  { siteId: -41, slug: "yvrdomestic", airport: "YVR", name: "Plaza Premium Lounge YVR Domestic", timeZone: "America/Vancouver" },
  { siteId: -42, slug: "yvrustransborder", airport: "YVR", name: "Plaza Premium Lounge YVR Transborder", timeZone: "America/Vancouver" },
  { siteId: -43, slug: "yvrplazapremiuminter", airport: "YVR", name: "Plaza Premium Lounge YVR International", timeZone: "America/Vancouver" },
  { siteId: -44, slug: "yul-salon-desjardin", airport: "YUL", name: "Salon Desjardins YUL Transborder", timeZone: "America/Toronto" },
  { siteId: -45, slug: "yulairfrancelounge8043", airport: "YUL", name: "Air France Lounge YUL", timeZone: "America/Toronto" },
  { siteId: -46, slug: "yegplazapremiumloung", airport: "YEG", name: "Plaza Premium Lounge YEG", timeZone: "America/Edmonton" },
  { siteId: -47, slug: "gruplazapremiumloung", airport: "GRU", name: "Plaza Premium Lounge GRU T2", timeZone: "America/Sao_Paulo" },
  { siteId: -48, slug: "salapedrapreta", airport: "GRU", name: "Sala Pedra Preta GRU T3", timeZone: "America/Sao_Paulo" },
  // No1 Lounges
  { siteId: -49, slug: "lhr3m", airport: "LHR", name: "My Lounge LHR T3", timeZone: "Europe/London" },
  { siteId: -50, slug: "ltn01", airport: "LTN", name: "No1 Lounge LTN", timeZone: "Europe/London" },
  { siteId: -51, slug: "ltn0m", airport: "LTN", name: "My Lounge LTN", timeZone: "Europe/London" },
  // Independent
  { siteId: -52, slug: "turkishloungeiad", airport: "IAD", name: "Turkish Airlines Lounge IAD", timeZone: "America/New_York" },
  { siteId: -53, slug: "primeclassloungejfk", airport: "JFK", name: "Primeclass Lounge JFK", timeZone: "America/New_York" },
  // Delta Sky Club entry queues. They often sit empty while the club has room, and most clubs have none.
  // The deltalounges account's other locations are in-club service desks, not entry.
  { siteId: -54, slug: "deltalng-phx-f8", airport: "PHX", name: "Delta Sky Club PHX", timeZone: "America/Phoenix" },
  { siteId: -55, slug: "deltalng-pbi-c4", airport: "PBI", name: "Delta Sky Club PBI", timeZone: "America/New_York" },
  { siteId: -56, slug: "deltalng-bos-a6", airport: "BOS", name: "Delta Sky Club BOS A6", timeZone: "America/New_York" },
];

// Delta Sky Club entry queues on Moviik, keyed by the virtual-ticket connection key in the club's QR code.
export const MOVIIK_LOUNGES = [
  { siteId: -57, connectionKey: "74A3F1", airport: "TPA", name: "Delta Sky Club TPA", timeZone: "America/New_York" },
];
