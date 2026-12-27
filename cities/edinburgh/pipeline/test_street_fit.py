"""Regression checks for trimmed street geometry in British National Grid metres."""

import unittest

import shapely as sh
from align_fixtures import fit
from street_detail import fitted_paint
from street_model import cycle_width, fit_flight


class StreetFitTest(unittest.TestCase):
    def test_council_column_on_detached_path(self):
        path = sh.box(0, -10, 2, 10)
        empty = sh.Polygon()
        q, _, arm = fit(sh.Point(1.1, 0), "street_lamp", path, empty, empty)
        self.assertAlmostEqual(q.x, 1.79)
        self.assertAlmostEqual(q.y, 0)
        self.assertEqual(arm, 0.52)
        verge = sh.Point(-1, 0)
        self.assertEqual(fit(verge, "street_lamp", path, empty, empty)[0], verge)

    def test_whole_bin_clears_road_and_unfittable_sites_are_omitted(self):
        path = sh.box(0, -10, 2, 10)
        road = sh.box(-12, -10, 0, 10)
        q, _, _ = fit(sh.Point(-1, 0), "waste_basket", path, road, sh.Polygon())
        self.assertAlmostEqual(q.x, 0.36)
        self.assertTrue(q.buffer(0.27).disjoint(road))
        for kind in ("waste_basket", "street_lamp"):
            self.assertIsNone(fit(sh.Point(-6, 0), kind, path, road, sh.Polygon()))

    def test_crossings_and_segregated_width(self):
        self.assertIsNone(cycle_width({"cycleway": "crossing"}))
        self.assertIsNone(cycle_width({"foot": "designated", "segregated": "no"}))
        self.assertEqual(
            cycle_width({"width": "4", "cycleway:width": "2", "segregated": "yes"}),
            2,
        )

    def test_paint_clears_both_kerbs_and_does_not_bridge_a_junction(self):
        # The stored road is in local decimetres, the input lines in BNG metres.
        road = sh.STRtree([sh.box(-200, -40, 200, 40)])
        along = sh.LineString([(322470, 672503), (322530, 672503)])
        across = sh.LineString([(322500, 672480), (322500, 672520)])
        (lane,) = fitted_paint(along, 1.5, False, road)
        self.assertLess(lane.length, 40)
        self.assertGreater(lane.length, 37)
        tracks = list(fitted_paint(across, 2, True, road))
        self.assertEqual(len(tracks), 2)
        for track in tracks:
            self.assertGreater(track.distance(sh.Point(322500, 672500)), 5)
        self.assertFalse(list(fitted_paint(across, 2, False, sh.STRtree([]))))

    def test_nine_steps_between_two_roads(self):
        route = sh.LineString([(0, 0), (28, 0)])
        road = sh.union_all([sh.box(-10, -5, 6, 5), sh.box(22, -5, 32, 5)])
        height = lambda x, y: min(4, max(0, x - 12)) * 0.3
        fitted = fit_flight(route, 9, 1.8, road, height)
        self.assertTrue(fitted.buffer(0.9).disjoint(road))
        self.assertAlmostEqual(fitted.length, 4.05)
        self.assertLess(fitted.distance(sh.Point(14, 0)), 0.01)
        self.assertIsNone(fit_flight(route, 9, 1.8, sh.box(-1, -3, 29, 3), height))
