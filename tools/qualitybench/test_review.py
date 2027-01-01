from pathlib import Path
import json
import wave

import numpy as np
import pytest

from review import build, signal


def test_warnings():
    assert signal(np.zeros(10), 10)["flags"] == ["very quiet"]
    assert signal(np.ones(10), 10)["flags"] == ["possible clipping"]
    samples = np.full(2000, 0.2)
    samples[0] = 1.05
    assert "exceeds full scale" in signal(samples, 1000)["flags"][0]
    with pytest.raises(ValueError):
        signal(np.array([np.nan]), 1)


def test_lane_separation(tmp_path: Path):
    path = tmp_path / "<tag>.wav"
    with wave.open(str(path), "wb") as out:
        out.setparams((1, 2, 24000, 0, "NONE", ""))
        out.writeframes(bytes(48000))
    for lane in ("nsfw", "sfw"):
        build(tmp_path, lane, [path])
        target = tmp_path / lane
        assert not target.stat().st_mode & 0o077
        assert "<tag>" not in (target / "index.html").read_text()
        row, = json.loads((target / "index.json").read_text())
        assert row["lane"] == lane and row["human_review"] == "pending"
        assert row["metrics"]["flags"] == ["very quiet"]
        with pytest.raises(FileExistsError):
            build(tmp_path, lane, [path])
