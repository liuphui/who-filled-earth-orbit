import json
import os

import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(ROOT, "site", "data", "sats.js")

GROUPS = ["SpaceX (USA)", "USA (other)", "China", "USSR / Russia", "Europe", "Rest of world"]
# European states, plus European / Europe-based international organisations (ESA, EU,
# EUMETSAT, Eutelsat, ESRO, Inmarsat). Intelsat, Arabsat, NATO etc. stay in "Rest of world".
EUROPE = {"UK", "F", "D", "I", "E", "NL", "B", "L", "S", "N", "DK", "FI", "CH", "AT", "P", "GR",
          "IE", "PL", "CZ", "CSFR", "CSSR", "SK", "HU", "SI", "HR", "RO", "BG", "LT", "LV", "EE",
          "MC", "UA", "BY", "MD", "ME", "ESIB", "I-ESA", "I-ESRO", "I-EU", "I-EUM", "I-EUT", "I-INM"}
MON = {m: i for i, m in enumerate(["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                                   "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}
MAX_ALT = 50000
STATE_NAMES = {
    "US": "USA", "SU": "USSR", "RU": "Russia", "CN": "China", "HK": "Hong Kong", "F": "France",
    "J": "Japan", "UK": "UK", "IN": "India", "D": "Germany", "I": "Italy", "E": "Spain",
    "CA": "Canada", "KR": "South Korea", "L": "Luxembourg", "AU": "Australia", "IL": "Israel",
    "I-ESA": "ESA", "I-INT": "Intelsat", "I-EUM": "EUMETSAT", "I-EUT": "Eutelsat", "I-INM": "Inmarsat",
    "I-ARAB": "Arabsat", "I-NATO": "NATO", "I-EU": "EU", "I-ESRO": "ESRO", "TW": "Taiwan",
    "BR": "Brazil", "AR": "Argentina", "IR": "Iran", "UAE": "UAE", "SA": "Saudi Arabia",
    "SG": "Singapore", "TR": "Turkey", "ID": "Indonesia", "MX": "Mexico", "NZ": "New Zealand",
    "NL": "Netherlands", "FI": "Finland", "N": "Norway", "S": "Sweden", "DK": "Denmark",
    "CH": "Switzerland", "PL": "Poland", "KZ": "Kazakhstan", "UA": "Ukraine", "EG": "Egypt",
    "T": "Thailand", "MY": "Malaysia", "PK": "Pakistan", "ZA": "South Africa", "KP": "North Korea",
    "UY": "Uruguay", "GR": "Greece", "B": "Belgium", "CZ": "Czechia", "MN": "Mongolia", "HU": "Hungary",
    "LT": "Lithuania", "P": "Portugal", "PH": "Philippines", "BG": "Bulgaria", "CL": "Chile", "DZ": "Algeria",
    "VN": "Vietnam", "RW": "Rwanda", "NG": "Nigeria", "BY": "Belarus", "AT": "Austria", "ESRO": "ESRO",
    "MA": "Morocco", "PE": "Peru", "SK": "Slovakia", "HKUK": "Hong Kong (British)", "RO": "Romania",
    "EC": "Ecuador", "CO": "Colombia", "BM": "Bermuda", "VE": "Venezuela", "AZ": "Azerbaijan", "EE": "Estonia",
    "QA": "Qatar", "MC": "Monaco", "NP": "Nepal", "KW": "Kuwait", "CSSR": "Czechoslovakia",
    "CSFR": "Czechoslovakia (CSFR)", "I-RASC": "RASCOM (African satellite organisation)", "MU": "Mauritius",
    "PR": "Puerto Rico", "IE": "Ireland", "BD": "Bangladesh", "AO": "Angola", "KE": "Kenya", "BT": "Bhutan",
    "ET": "Ethiopia", "SI": "Slovenia", "TN": "Tunisia", "AM": "Armenia", "ZW": "Zimbabwe", "DJ": "Djibouti",
    "BO": "Bolivia", "PG": "Papua New Guinea", "LA": "Laos", "LV": "Latvia", "GH": "Ghana", "CR": "Costa Rica",
    "JO": "Jordan", "LK": "Sri Lanka", "SD": "Sudan", "GT": "Guatemala", "PY": "Paraguay", "MYM": "Myanmar",
    "MD": "Moldova", "UG": "Uganda", "SN": "Senegal", "OM": "Oman", "HR": "Croatia", "BW": "Botswana",
    "BH": "Bahrain", "SB": "Solomon Islands", "ESIB": "Spain (Balearic Islands)", "ME": "Montenegro",
}


def read(name):
    df = pd.read_csv(os.path.join(RAW, name), sep="\t", skiprows=[1], dtype=str, keep_default_na=False)
    df.columns = [c.lstrip("#") for c in df.columns]
    return df.apply(lambda s: s.str.strip())


def month_index(s):
    m = s.str.extract(r"^(\d{4})(?:\s+(\w{3}))?")
    return (pd.to_numeric(m[0], errors="coerce") - 1957) * 12 + m[1].map(MON).fillna(5)


def group(state, owner):
    if owner == "SPXS":
        return 0
    if state == "US":
        return 1
    if state in ("CN", "HK"):
        return 2
    if state in ("SU", "RU"):
        return 3
    if state in EUROPE:
        return 4
    return 5


def main():
    cur = read("satcat.tsv")
    cur = cur[cur.Type.str.startswith("P") & cur.JCAT.str.startswith("S")].copy()
    print(f"Payloads in satcat: {len(cur):,}")

    # still up = Status O (free Earth orbit). Payloads with no decay date that are attached to
    # another object (AO) or flagged OX are dropped; everything else has a decay/leave date.
    live = cur.DDate == "-"
    drop = live & (cur.Status != "O")
    print(f"Dropped {drop.sum()} live payloads not in free Earth orbit "
          f"({cur[drop].Status.value_counts().to_dict()})")
    cur = cur[~drop].copy()

    # one orbit per satellite: the catalogue orbit (usually from early operations); escape
    # trajectories (negative apogee, e.g. planetary probes) are dropped
    num = lambda s: pd.to_numeric(s, errors="coerce")
    cur["p"], cur["a"], cur["inc"] = num(cur.Perigee), num(cur.Apogee), num(cur.Inc)
    cur["alt"] = (cur.p + cur.a) / 2
    ok = cur.p.notna() & cur.a.notna() & cur.inc.notna() & (cur.p > 80) & (cur.a >= cur.p) & (cur.alt <= MAX_ALT)
    print(f"Dropped without usable orbit / above {MAX_ALT:,} km: {(~ok).sum():,} "
          f"({(~ok & (cur.DDate == '-')).sum()} of them still up)")
    cur = cur[ok].copy()

    t0 = month_index(cur.SDate).fillna(month_index(cur.LDate))
    cur = cur[t0.notna()].copy()
    live = cur.DDate == "-"
    cur["t0"] = t0[t0.notna()].astype(int)
    t1 = month_index(cur.DDate)
    cur["t1"] = np.where(live, -1, np.maximum(t1.fillna(cur.t0), cur.t0)).astype(int)

    cur["g"] = [group(s, o) for s, o in zip(cur.State, cur.Owner)]
    # screen angle in degrees = inclination (0 = to the right / equatorial prograde, 90 = up /
    # polar, 180 = to the left / equatorial retrograde), plus +-0.6 deg jitter against over-plotting
    rng = np.random.default_rng(1957)
    cur["ang"] = np.clip(cur.inc + rng.uniform(-0.6, 0.6, len(cur)), 0, 180)

    states = cur.State.value_counts().index.tolist()
    st_id = {s: i for i, s in enumerate(states)}
    last = int(max(cur.t0.max(), cur.t1.max()))
    out = {
        "meta": {
            "source": "GCAT General Catalog of Artificial Space Objects, J. McDowell (planet4589.org)",
            "updated": "2026 Dec 25",
            "lastMonth": last,
            "sats": int(len(cur)),
            "live": int(live.sum()),
        },
        "groups": GROUPS,
        "states": [STATE_NAMES.get(s, s) for s in states],
        # international organisations (codes I-...), listed separately in the country list
        "intl": [int(s.startswith("I-")) for s in states],
        "s": {
            "name": cur.Name.tolist(),
            "t0": cur.t0.tolist(),
            "t1": cur.t1.tolist(),
            "g": cur.g.tolist(),
            "st": cur.State.map(st_id).tolist(),
            "p": cur.p.round().astype(int).tolist(),
            "a": cur.a.round().astype(int).tolist(),
            "inc": cur.inc.round(1).tolist(),
            "ang": cur.ang.round(2).tolist(),
        },
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("window.SATS=")
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
        f.write(";\n")
    print(f"Satellites {len(cur):,} (still up {live.sum():,}); "
          f"by group up: {cur[live].g.value_counts().sort_index().tolist()} -> {OUT} "
          f"({os.path.getsize(OUT) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
