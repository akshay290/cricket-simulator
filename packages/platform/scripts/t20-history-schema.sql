PRAGMA foreign_keys = ON;

CREATE TABLE matches (
    id TEXT PRIMARY KEY NOT NULL,
    cohort TEXT NOT NULL CHECK (cohort IN ('IPL', 'MT20I', 'WT20I')),
    match_year INTEGER NOT NULL,
    match_date TEXT NOT NULL,
    season TEXT,
    competition TEXT,
    venue TEXT,
    city TEXT,
    gender TEXT,
    team_a TEXT,
    team_b TEXT,
    toss_winner TEXT,
    toss_decision TEXT,
    winner TEXT,
    result TEXT,
    outcome_method TEXT,
    scheduled_overs REAL,
    balls_per_over INTEGER NOT NULL CHECK (balls_per_over > 0),
    comparable_20 INTEGER NOT NULL CHECK (comparable_20 IN (0, 1)),
    comparison_exclusion TEXT,
    source_archive TEXT NOT NULL,
    source_revision INTEGER,
    source_data_version TEXT
);

CREATE TABLE players (
    id TEXT PRIMARY KEY NOT NULL,
    display_name TEXT NOT NULL
);

CREATE TABLE match_players (
    match_id TEXT NOT NULL REFERENCES matches (id),
    team TEXT NOT NULL,
    player_id TEXT NOT NULL REFERENCES players (id),
    name TEXT NOT NULL,
    listed_in_squad INTEGER NOT NULL CHECK (listed_in_squad IN (0, 1)),
    PRIMARY KEY (match_id, team, player_id)
) WITHOUT ROWID;

CREATE TABLE innings (
    id INTEGER PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches (id),
    innings_no INTEGER NOT NULL CHECK (innings_no > 0),
    batting_team TEXT NOT NULL,
    bowling_team TEXT,
    is_super_over INTEGER NOT NULL CHECK (is_super_over IN (0, 1)),
    scheduled_balls INTEGER,
    target_runs INTEGER,
    total_runs INTEGER NOT NULL,
    wickets INTEGER NOT NULL,
    legal_balls INTEGER NOT NULL,
    penalty_pre INTEGER NOT NULL,
    penalty_post INTEGER NOT NULL,
    absent_hurt INTEGER NOT NULL,
    forfeited INTEGER NOT NULL CHECK (forfeited IN (0, 1)),
    UNIQUE (match_id, innings_no)
);

CREATE TABLE deliveries (
    id INTEGER PRIMARY KEY,
    innings_id INTEGER NOT NULL REFERENCES innings (id),
    delivery_no INTEGER NOT NULL CHECK (delivery_no > 0),
    over_no INTEGER NOT NULL CHECK (over_no >= 0),
    source_delivery TEXT,
    phase TEXT CHECK (phase IN ('powerplay', 'middle', 'death')),
    phase_source TEXT,
    legal INTEGER NOT NULL CHECK (legal IN (0, 1)),
    balls_before INTEGER NOT NULL,
    balls_remaining INTEGER,
    runs_before INTEGER NOT NULL,
    wickets_before INTEGER NOT NULL,
    target_runs INTEGER,
    required_rate REAL,
    batter_id TEXT NOT NULL REFERENCES players (id),
    non_striker_id TEXT NOT NULL REFERENCES players (id),
    bowler_id TEXT NOT NULL REFERENCES players (id),
    batter_position INTEGER NOT NULL CHECK (batter_position > 0),
    non_striker_position INTEGER NOT NULL CHECK (non_striker_position > 0),
    batter_balls_before INTEGER NOT NULL,
    non_striker_balls_before INTEGER NOT NULL,
    batter_runs_before INTEGER NOT NULL,
    bowler_balls_before INTEGER NOT NULL,
    bowler_runs_before INTEGER NOT NULL,
    bowler_wickets_before INTEGER NOT NULL,
    partnership_runs_before INTEGER NOT NULL,
    partnership_balls_before INTEGER NOT NULL,
    balls_since_wicket INTEGER,
    recent_wickets_6 INTEGER NOT NULL,
    recent_wickets_12 INTEGER NOT NULL,
    recent_runs_6 INTEGER NOT NULL,
    free_hit INTEGER NOT NULL CHECK (free_hit IN (0, 1)),
    bat_runs INTEGER NOT NULL,
    total_runs INTEGER NOT NULL,
    extras_runs INTEGER NOT NULL,
    wides INTEGER NOT NULL,
    no_balls INTEGER NOT NULL,
    byes INTEGER NOT NULL,
    leg_byes INTEGER NOT NULL,
    penalty_runs INTEGER NOT NULL,
    boundary INTEGER NOT NULL CHECK (boundary IN (0, 1)),
    wickets_lost INTEGER NOT NULL,
    UNIQUE (innings_id, delivery_no)
);

CREATE TABLE dismissals (
    id INTEGER PRIMARY KEY,
    delivery_id INTEGER NOT NULL REFERENCES deliveries (id),
    player_id TEXT NOT NULL REFERENCES players (id),
    dismissal_kind TEXT NOT NULL,
    counts_as_wicket INTEGER NOT NULL CHECK (counts_as_wicket IN (0, 1)),
    bowler_credited INTEGER NOT NULL CHECK (bowler_credited IN (0, 1))
);

CREATE TABLE dismissal_fielders (
    dismissal_id INTEGER NOT NULL REFERENCES dismissals (id),
    player_id TEXT REFERENCES players (id),
    position INTEGER NOT NULL,
    substitute INTEGER NOT NULL CHECK (substitute IN (0, 1)),
    PRIMARY KEY (dismissal_id, position)
) WITHOUT ROWID;

CREATE VIEW v_delivery_situations AS
SELECT d.*, i.innings_no, i.is_super_over, i.batting_team, i.bowling_team,
       m.id AS match_id, m.cohort, m.match_year, m.match_date, m.competition, m.venue,
       m.comparable_20, m.comparison_exclusion, m.winner, m.result, m.outcome_method
FROM deliveries AS d
JOIN innings AS i ON i.id = d.innings_id
JOIN matches AS m ON m.id = i.match_id;

CREATE VIEW v_innings_situations AS
SELECT i.*, m.cohort, m.match_year, m.match_date, m.competition, m.venue,
       m.comparable_20, m.comparison_exclusion, m.winner, m.result, m.outcome_method
FROM innings AS i
JOIN matches AS m ON m.id = i.match_id;

-- Build indexes after import
CREATE INDEX matches_cohort_year_idx ON matches (cohort, match_year, comparable_20);
CREATE INDEX match_players_player_idx ON match_players (player_id);
CREATE INDEX deliveries_batter_idx ON deliveries (batter_id);
CREATE INDEX deliveries_bowler_idx ON deliveries (bowler_id);
CREATE INDEX dismissals_delivery_idx ON dismissals (delivery_id);
CREATE INDEX dismissal_fielders_player_idx ON dismissal_fielders (player_id);
