// Globals and data shapes of the small inline-script pages (see pages.json).

/** iOS Safari: true when the page runs as a Home Screen app (duo-check.html). */
interface Navigator {
  standalone?: boolean;
}

/** dashboard/coach.html: /api/coach from Mayhem Stats on the owner's PC (importer/live_coach.py). history: [seconds, chance]. */
interface CoachGame {
  minute: number;
  win: number;
  ffLine: number | null;
  ffHint: boolean;
  history: [number, number][];
}
interface CoachAnswer {
  /** null while the account is being checked. */
  owner: boolean | null;
  game: CoachGame | null;
}

/** dashboard/played.html: the link's #part from My Stats (older links carry just the games). */
interface PlayedGame {
  champion: string;
  win: boolean;
  at: number;
}
interface PlayedLink {
  played?: PlayedGame[];
  top?: string[];
  owned?: string[];
  banner?: { champion: string; num?: number };
}
