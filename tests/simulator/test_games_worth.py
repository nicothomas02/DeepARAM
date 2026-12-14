"""Games the simulator is worth (simulator/tools/calibration.py games_worth, roadmap M0): checked on made-up data
whose answer is known. A prediction that sees an option's true lead through noise of variance s^2 tells as much as
c / s^2 real games (c = real noise per game), whatever scale the prediction is on."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "simulator", "tools"))
import calibration as cal


def made_up(pred_noise, scale=0.5, champions=300, options=10, tau=3.0, seed=3):
    rng = np.random.default_rng(seed)
    ds, pred = [], []
    for c in range(champions):
        for _ in range(options):
            true = rng.normal(0, tau)
            games = int(rng.integers(300, 3000))
            se = 50 / np.sqrt(games)  # a 50% win rate: 2,500 squared points of noise per game
            ds.append({"champ": f"c{c}", "kind": "item", "y": true + rng.normal(0, se), "se_pts": se, "games": games})
            pred.append(scale * (true + rng.normal(0, pred_noise)))
    return ds, pred


def test_recovers_the_known_number_of_games():
    ds, pred = made_up(pred_noise=3.0)  # worth 2,500 / 9 = 278 games
    gw = cal.games_worth(ds, pred)
    assert set(gw) == {"item", "all"}
    assert 278 * 0.8 < gw["item"]["games"] < 278 * 1.25
    lo, hi = gw["item"]["ci95"]
    assert lo < 278 < hi
    assert 0.4 < gw["item"]["slope"] / 2 < 0.6  # prediction on half scale -> slope about 2


def test_a_better_prediction_is_worth_more_games():
    weak = cal.games_worth(*made_up(pred_noise=6.0))["item"]["games"]  # 69 games
    strong = cal.games_worth(*made_up(pred_noise=1.5))["item"]["games"]  # 1,111 games
    assert weak < 100 < 800 < strong


def test_a_prediction_unrelated_to_real_leads_is_worth_almost_nothing():
    ds, _ = made_up(pred_noise=3.0)
    rng = np.random.default_rng(5)
    gw = cal.games_worth(ds, list(rng.normal(0, 1, len(ds))))
    assert gw["item"]["games"] < 5
