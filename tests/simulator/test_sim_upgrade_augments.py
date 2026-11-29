"""Upgrade augments that only work on top of their item: Upgrade Death's Dance (more damage delayed, a bigger
takedown heal) and Upgrade Sundered Sky (shorter per-target cooldown, a bigger missing-Health heal) keep the holder
alive longer than the item alone."""
import json

FAST = ["--trials", "300", "--seed", "3", "--json", "--allies", ""]


def _summary(run_sim, champ, items, augs=""):
    args = ["--champ", champ, "--items", items, *FAST] + (["--augs", augs] if augs else [])
    return json.loads(run_sim("mayhem_sim", args, check=True).stdout)["members"][0]["summary"]


def test_upgrade_deaths_dance_keeps_you_alive_longer(run_sim):
    base = _summary(run_sim, "Garen", "deaths_dance,steraks,black_cleaver")
    up = _summary(run_sim, "Garen", "deaths_dance,steraks,black_cleaver", "upgrade_deaths_dance")
    assert up["time_alive"] > base["time_alive"]


def test_upgrade_sundered_sky_heals_more(run_sim):
    base = _summary(run_sim, "Garen", "sundered_sky,steraks,deaths_dance")
    up = _summary(run_sim, "Garen", "sundered_sky,steraks,deaths_dance", "upgrade_sundered_sky")
    assert up["healing"] > base["healing"] * 1.1
    assert up["time_alive"] > base["time_alive"]
