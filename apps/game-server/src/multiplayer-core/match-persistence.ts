import type {
  JsonValue,
  MatchEvent,
  MatchPhase,
  PlayerSeat,
  RevisionedMatchEvent,
  RulesInitialStateOptions,
  SpectatorSeat
} from "./types.js";

export const PersistedMatchFormatVersion = 8;

export interface PersistedMatch<State> {
  readonly format_version: typeof PersistedMatchFormatVersion;
  readonly match_id: string;
  readonly join_mode: "free_play" | "paid_room";
  readonly player_count: number;
  readonly initial_state_options?: RulesInitialStateOptions | undefined;
  readonly phase: MatchPhase;
  readonly revision: number;
  readonly state: State;
  readonly players: readonly PlayerSeat[];
  readonly spectators: readonly SpectatorSeat[];
  readonly recent_events: readonly RevisionedMatchEvent[];
  readonly turn_deadline_at: string | null;
}

export interface MatchPersistence<State> {
  load(match_id: string): Promise<PersistedMatch<State> | undefined>;
  loadActiveMatches(): Promise<readonly PersistedMatch<State>[]>;
  loadJournal(match_id: string): Promise<readonly MatchJournalEntry[]>;
  listSettlements(after_cursor: string, limit: number): Promise<SettlementIndexPage>;
  save(match: PersistedMatch<State>, journal_entry?: MatchJournalEntry): Promise<void>;
}

export interface SettlementIndexItem {
  readonly cursor: string;
  readonly match_id: string;
  readonly finalized_revision: number;
  readonly finalized_at: string;
}

export interface SettlementIndexPage {
  readonly items: readonly SettlementIndexItem[];
  readonly next_cursor: string;
  readonly has_more: boolean;
}

export type MatchJournalSource = "seat_joined" | "player_command" | "turn_timeout";

export interface MatchJournalEntry {
  readonly schema_version: 1;
  readonly match_id: string;
  readonly revision: number;
  readonly occurred_at: string;
  readonly server_build_version: string;
  readonly source: MatchJournalSource;
  readonly actor_player_id: string | null;
  readonly action: Readonly<Record<string, JsonValue>>;
  readonly events: readonly MatchEvent[];
  readonly state_sha256: string;
}
