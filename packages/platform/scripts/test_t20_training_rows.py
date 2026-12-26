import math
import unittest

from t20_training_rows import clean_outcome, is_legal, innings_rows, new_counts


def delivery(batter, partner, bat_runs=0, *, extras=None, wicket=None, non_boundary=False):
    extras = extras or {}
    extra_runs = sum(extras.values())
    row = {
        "batter": batter,
        "non_striker": partner,
        "runs": {"batter": bat_runs, "total": bat_runs + extra_runs, "extras": extra_runs},
    }
    if extras:
        row["extras"] = extras
    if wicket:
        row["wickets"] = [{"kind": wicket}]
    if non_boundary:
        row["runs"]["non_boundary"] = True
    return row


def inning(deliveries, target=177):
    return {"target": {"runs": target}, "overs": [{"over": 0, "deliveries": deliveries}]}


class TrainingRowsTest(unittest.TestCase):
    def test_excluded_balls_only_advance_later_features(self):
        counts = new_counts()
        examples = list(innings_rows(inning([
            delivery("A", "B", extras={"wides": 1}),
            delivery("A", "B", 2, extras={"noballs": 1}),
            delivery("A", "B", extras={"wides": 1}),
            delivery("A", "B"),
            delivery("B", "A", extras={"byes": 1}),
            delivery("B", "A", wicket="bowled"),
            delivery("A", "C", 1),
            delivery("C", "A", 1, wicket="run out"),
            delivery("A", "D"),
        ]), "9001", 2024, "development", 1, counts))

        self.assertEqual([(row["rowId"], row["outcome"]) for row in examples], [
            ("9001:1:6", "W"), ("9001:1:7", "1"), ("9001:1:9", "0"),
        ])
        wicket, next_ball, after_run_out = examples
        self.assertEqual((wicket["balls"], wicket["runs"], wicket["wickets"], wicket["target"]), (2, 6, 0, 177))
        self.assertEqual((wicket["strikerBalls"], wicket["nonStrikerBalls"]), (1, 2))
        self.assertEqual((wicket["strikerPosition"], wicket["nonStrikerPosition"]), (1, 0))
        self.assertEqual((wicket["partnershipBalls"], wicket["partnershipRuns"]), (2, 6))
        self.assertIsNone(wicket["ballsSinceWicket"])
        self.assertEqual(wicket["recentWicketWeight"], 0)
        self.assertEqual((next_ball["balls"], next_ball["wickets"], next_ball["ballsSinceWicket"]), (3, 1, 0))
        self.assertEqual((next_ball["partnershipBalls"], next_ball["partnershipRuns"]), (0, 0))
        self.assertEqual(next_ball["nonStrikerPosition"], 2)
        self.assertEqual((after_run_out["runs"], after_run_out["wickets"]), (8, 2))
        self.assertEqual((after_run_out["recentWickets6"], after_run_out["recentWickets12"]), (2, 2))
        self.assertTrue(math.isclose(after_run_out["recentWicketWeight"], 11 / 6))
        self.assertEqual(after_run_out["nonStrikerPosition"], 3)

        self.assertEqual(counts["deliveries"], 9)
        self.assertEqual(counts["legalDeliveries"], 6)
        self.assertEqual(counts["excludedLegalDeliveries"], 3)
        self.assertEqual(counts["legalWickets"], 2)
        self.assertEqual(counts["exclusions"], {
            "wide": 2, "noBall": 1, "freeHit": 1, "legalExtras": 1, "compoundWicket": 1,
        })

    def test_wicket_windows_use_previous_legal_balls(self):
        examples = list(innings_rows(inning([
            delivery("A", "B", wicket="caught"),
            delivery("C", "B", extras={"wides": 1}),
            *[delivery("C", "B") for _ in range(13)],
        ]), "9002", 2026, "holdout", 0, new_counts()))

        first_wicket, first_after, *rest = examples
        self.assertIsNone(first_wicket["target"])
        self.assertEqual((first_after["deliveryIndex"], first_after["ballsSinceWicket"]), (3, 0))
        by_age = {row["ballsSinceWicket"]: row for row in (first_after, *rest)}
        self.assertEqual(by_age[5]["recentWickets6"], 1)
        self.assertEqual(by_age[6]["recentWickets6"], 0)
        self.assertEqual(by_age[11]["recentWickets12"], 1)
        self.assertEqual(by_age[12]["recentWickets12"], 0)
        self.assertEqual(by_age[12]["recentWicketWeight"], 0)

    def test_non_contact_and_non_boundary_outcomes_are_reserved(self):
        for ball, label in (
            (delivery("A", "B", wicket="run out"), "runOut"),
            (delivery("A", "B", wicket="retired out"), "otherDismissal"),
            (delivery("A", "B", 4, non_boundary=True), "otherBatRuns"),
            (delivery("A", "B", 5), "otherBatRuns"),
        ):
            with self.subTest(exclusion=label):
                self.assertEqual(clean_outcome(ball, is_legal(ball), False), (None, label))


if __name__ == "__main__":
    unittest.main()
