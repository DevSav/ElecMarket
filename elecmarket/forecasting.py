"""Causal forecasting challengers for household load; no pre-trained accuracy claims.

Regular quarter-hour UTC histories, with civil-time calendar features. Training,
calibration and evaluation must be chronological. Published prices are inputs,
not targets to forecast again. This offline module is not connected to demo data.
"""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import numpy as np


class LoadForecaster:
    def __init__(self, method="seasonal", alpha=10.0):
        if method not in ("seasonal", "ridge") or alpha <= 0:
            raise ValueError("Choose seasonal or ridge, with positive regularization")
        self.method, self.alpha = method, alpha

    def fit(self, timestamps, values):
        stamps, y = list(timestamps), np.asarray(values, float)
        if len(stamps) != len(y) or len(y) < 14*96 or not np.isfinite(y).all() or (y < 0).any():
            raise ValueError("Load training requires at least 14 complete days of finite nonnegative data")
        if any(t.utcoffset() is None for t in stamps):
            raise ValueError("Timezone-aware timestamps are required")
        stamps = [t.astimezone(timezone.utc) for t in stamps]
        if any(b-a != timedelta(minutes=15) for a,b in zip(stamps, stamps[1:])):
            raise ValueError("History must be chronological, unique, and quarter-hourly without gaps")
        self.history = dict(zip(stamps, y))
        self.cutoff = stamps[-1]
        if self.method == "ridge":
            x = np.array([self._features(t) for t in stamps[7*96:]])
            target = y[7*96:]
            self.mean, self.scale = x.mean(axis=0), x.std(axis=0)
            self.scale[self.scale < 1e-8] = 1
            x = np.column_stack([np.ones(len(x)), (x-self.mean)/self.scale])
            regularizer = np.eye(x.shape[1])*self.alpha
            regularizer[0,0] = 0
            self.coef = np.linalg.solve(x.T@x+regularizer, x.T@target)
        return self

    def _features(self, t):
        civil = t.astimezone(ZoneInfo("Europe/Brussels"))
        slot = civil.hour*4+civil.minute/15
        return [self.history[t-timedelta(days=d)] for d in (1,2,7)] + [
            np.sin(2*np.pi*slot/96),np.cos(2*np.pi*slot/96),float(civil.weekday()>=5)]

    def predict(self, timestamps):
        if not hasattr(self, "cutoff"):
            raise ValueError("Fit the forecaster first")
        stamps = list(timestamps)
        if any(t.utcoffset() is None for t in stamps):
            raise ValueError("Timezone-aware forecast timestamps are required")
        stamps = [t.astimezone(timezone.utc) for t in stamps]
        if any(t <= self.cutoff or t > self.cutoff+timedelta(days=1) for t in stamps):
            raise ValueError("Forecast timestamps must be after training and within 24 hours of cutoff")
        try:
            if self.method == "seasonal":
                return np.array([self.history[t-timedelta(days=7)] for t in stamps])
            x = (np.array([self._features(t) for t in stamps])-self.mean)/self.scale
            return np.maximum(0, np.column_stack([np.ones(len(x)),x])@self.coef)
        except KeyError as exc:
            raise ValueError("Forecast grid is misaligned with history") from exc


def walk_forward(timestamps, values, initial_days=21):
    """Daily refits with future observations unavailable to each forecast.

    Returns both challengers; caller must reserve a further untouched test period
    before selecting a model. MAE is diagnostic, not evidence of bill savings.
    """
    stamps, y = list(timestamps), np.asarray(values,float)
    start = initial_days*96
    if initial_days < 14 or len(y) < start+96:
        raise ValueError("Need training history and at least one complete evaluation day")
    output = {}
    for method in ("seasonal", "ridge"):
        actual, predictions = [], []
        for end in range(start,len(y)-95,96):
            model = LoadForecaster(method).fit(stamps[:end],y[:end])
            predictions.extend(model.predict(stamps[end:end+96]))
            actual.extend(y[end:end+96])
        error = np.asarray(predictions)-np.asarray(actual)
        output[method] = {"mae_kw":float(np.abs(error).mean()),"rmse_kw":float(np.sqrt((error**2).mean())),
                          "evaluated_intervals":len(error), "predictions_kw":predictions}
    return output
