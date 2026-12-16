import json
import unittest
import numpy as np
from acoustics import RATE, analyze


def tone(hz, gain=.2):
    return gain * np.sin(np.arange(RATE) * (2*np.pi*hz/RATE))


class Measurements(unittest.TestCase):
    def test_pitch(self):
        for target in (110, 200, 430):
            r = analyze(tone(target))
            self.assertAlmostEqual(r["pitch"], target, delta=1)
            self.assertLess(r["iqr"], 1)
            self.assertAlmostEqual(r["rms"], -17, delta=.2)
            self.assertGreater(r["voiced"], 90)
            json.dumps(r, allow_nan=False)

    def test_pauses(self):
        gap = np.zeros(RATE//2)
        r = analyze(np.r_[gap, tone(180), gap, tone(250), gap])
        self.assertEqual(r["pauses"], [[1.5, 2]])
        self.assertEqual(r["phrase"], 2.5)
        self.assertTrue(all(p is None for t, p, v in r["curve"] if 1.6<t<1.9))
        self.assertLess(r["low"], 181)
        self.assertGreater(r["high"], 249)

    def test_brightness(self):
        a = analyze(tone(200) + tone(1600, .01))
        b = analyze(tone(200) + tone(1600, .02))
        self.assertAlmostEqual(b["brightness"]-a["brightness"], 6, delta=.1)

    def test_invalid(self):
        for x in (np.zeros(RATE), tone(190)[:2000], np.random.default_rng(5).normal(0, .03, RATE)):
            r = analyze(x)
            self.assertNotIn("pitch", r)
            self.assertTrue(r["warnings"])
        for x in ([], [float("nan")], np.zeros(121*RATE)):
            with self.assertRaises(ValueError):
                analyze(x)


if __name__ == "__main__":
    unittest.main()
