"""Local decimetre examples for two boarding sides of a UK street."""

import math
import unittest

import shapely as sh
from align_stops import COMPASS, fit


class BoardingTest(unittest.TestCase):
    def setUp(self):
        self.road = sh.STRtree([sh.box(-200, -40, 200, 40)])
        self.foot = sh.STRtree([sh.box(-200, -80, 200, -40), sh.box(-200, 40, 200, 80)])

    def test_opposite_edges_and_a_misplaced_boarding_point(self):
        for z, heading in [(-53, "E"), (18, "W")]:
            centre, angle, full = fit(
                sh.Point(0, z), COMPASS[heading], True, self.foot, self.road
            )
            self.assertTrue(full)
            self.assertGreater(abs(centre.y), 48)
            self.assertGreater(math.cos(angle - COMPASS[heading]), 0.99)
            self.assertLess(centre.y * math.cos(angle), 0)

    def test_conflicts_and_narrow_pavements_get_flags(self):
        p = sh.Point(0, -46)
        narrow = sh.STRtree([sh.box(-200, -48, 200, -40)])
        for foot, direction in [(narrow, "E"), (self.foot, "W")]:
            centre, angle, full = fit(p, COMPASS[direction], True, foot, self.road)
            self.assertFalse(full)
            self.assertLess(centre.y, -40)
            self.assertGreater(math.cos(angle - COMPASS[direction]), 0.99)

    def test_slim_shelter_clear_of_cycle_track(self):
        tracks = sh.STRtree([sh.box(-200, -72, 200, -49)])
        centre, angle, depth = fit(
            sh.Point(0, -18), COMPASS["E"], True, self.foot, self.road, tracks
        )
        self.assertEqual(depth, 3.5)
        self.assertGreater(centre.y - depth, -49)
        self.assertLess(centre.y + depth, -40)
        self.assertAlmostEqual(angle, 0)

    def test_no_model_in_the_carriageway_without_a_safe_position(self):
        self.assertIsNone(fit(sh.Point(0, 0), None, True, sh.STRtree([]), self.road))
