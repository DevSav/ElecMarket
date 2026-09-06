"""Re-solve a saved input snapshot without relabeling demo data as real data."""
import argparse
import json
from pathlib import Path

from elecmarket.models import Household, Interval
from elecmarket.optimizer import optimize

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("file",type=Path,help="JSON saved from /api/plans/{id}/inputs")
args = parser.parse_args()
data = json.loads(args.file.read_text(encoding="utf-8"))
result = optimize(Household.model_validate(data["household"]),[Interval.model_validate(i) for i in data["intervals"]])
print(json.dumps(result["metrics"],indent=2))
