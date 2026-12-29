"""Regression checks for trimmed street geometry in British National Grid metres."""

import unittest

import numpy as np
import shapely as sh
from align_fixtures import blocked_trees, facade_mount, fit
from street_detail import fitted_paint
from street_finish import centreline, residuals
from street_model import cycle_width, fit_flight
from traffic_calming import RISE, subdivide
from traffic_calming import fit as fit_hump


class StreetFitTest(unittest.TestCase):
    def test_centre_ignores_detached_strip_and_junction(self):
        road = sh.union_all(
            [sh.box(-50, -5.4, 50, 0.8), sh.box(-50, -10, 50, -7), sh.box(-4, 0, 4, 30)]
        )
        path = sh.LineString([(-40, 0), (40, 0)])
        line, samples, shift = centreline(path, 6.4, road)
        self.assertGreater(samples, 30)
        self.assertAlmostEqual(shift, 2.3)
        np.testing.assert_allclose(sh.get_coordinates(line)[:, 1], -2.3)

    def test_single_sample_errors_preserve_crossfall_and_kerb(self):
        y, x = np.indices((11, 11))
        pixels = 4 + x * 0.012 + y * 0.02
        centre = np.array([5])
        for diff in [0.4, -0.4, 0]:
            noisy = pixels.copy()
            noisy[5, 5] += diff
            np.testing.assert_allclose(residuals(noisy, centre, centre), -diff)
        pixels[:, 5:] += 0.12
        self.assertEqual(residuals(pixels, centre, centre)[0], 0)

    def test_hump_follows_sloping_asphalt_and_leaves_both_gutters_flat(self):
        road = sh.box(-10, -3, 10, 3)
        axis = sh.LineString([(-10, 1), (10, 1)])
        profile = fit_hump(1, np.array([0.0, 1]), "hump", axis, 6, road)
        np.testing.assert_allclose(profile.centre, [0, 0])
        self.assertAlmostEqual(profile.half, 2.75)
        along = profile.height(np.c_[np.linspace(-1.8, 0, 10), np.zeros(10)])
        self.assertTrue(np.all(np.diff(along) > 0))
        self.assertLess(along[1], 0.003)
        self.assertLess(RISE - along[-2], 0.003)
        for sign in [-1, 1]:
            lateral = np.array([3, 2.85, 2.75, 2.425, 2.1]) * sign
            np.testing.assert_allclose(
                profile.height(np.c_[np.zeros(5), lateral]), [0, 0, 0, RISE / 2, RISE]
            )
        block = {
            "vertices": [
                [-10, 3, -3],
                [10, 5, -3],
                [10, 5, 3],
                [-10, 3, 3],
                [10, 5.12, 4],
            ],
            "faces": [[1, 0, 1, 2], [1, 0, 2, 3], [2, 2, 3, 4]],
        }
        self.assertTrue(subdivide(block, [profile]))
        self.assertIn([2, 2, 3, 4], block["faces"])
        v = np.asarray(block["vertices"][5:])
        added = v[:, 1] - (4 + 0.1 * v[:, 0])
        np.testing.assert_allclose(added, profile.height(v[:, [0, 2]]), atol=0.00001)
        self.assertAlmostEqual(added.max(), RISE)
        self.assertGreaterEqual(len(np.unique(v[:, 0])), 19)
        table = fit_hump(2, np.array([0.0, 1]), "table", axis, 6, road)
        np.testing.assert_allclose(
            table.height(np.array([[-4, 0], [-2, 0], [0, 0], [2, 0], [4, 0]])),
            [0, RISE, RISE, RISE, 0],
        )
        self.assertIsNone(
            fit_hump(
                3,
                np.array([0.0, 1]),
                "table",
                axis,
                6,
                road.difference(sh.box(0.2, -3, 0.3, 3)),
            )
        )

    def test_lamps_use_back_of_pavement_on_either_side(self):
        road = sh.box(-3, -20, 3, 20)
        path = sh.union_all([sh.box(-6, -20, -3, 20), sh.box(3, -20, 5, 20)])
        for x, target in [(2.9, 4.79), (3, 4.79), (4.7, 4.79), (-3.1, -5.79)]:
            q, angle, arm, side = fit(
                sh.Point(x, 0), "street_lamp", path, road, sh.Polygon()
            )
            self.assertEqual(side, "back")
            self.assertAlmostEqual(q.x, target)
            self.assertTrue(q.buffer(0.15).within(path))
            self.assertGreater(angle * x, 0)
            self.assertEqual(arm, 1.05)

    def test_only_an_immediate_wall_changes_the_edge(self):
        road = sh.box(-3, -20, 3, 20)
        path = sh.union_all([sh.box(-5, -20, -3, 20), sh.box(3, -20, 5, 20)])
        wall = sh.box(5.15, -8, 5.27, 8)
        for x in (2.9, 3, 3.3, 4.8):
            q, angle, _, side = fit(sh.Point(x, 0), "street_lamp", path, road, wall)
            self.assertEqual(side, "near")
            self.assertAlmostEqual(q.x, 3.42)
            self.assertTrue(path.contains(q.buffer(0.15)))
            self.assertGreater(angle, 0)
        for x, z in ((-3.2, 0), (3.2, 9)):
            q, _, _, side = fit(sh.Point(x, z), "street_lamp", path, road, wall)
            self.assertEqual(side, "back")
            self.assertAlmostEqual(abs(q.x), 4.79)
        garden = sh.box(6, -8, 10, 8)
        self.assertEqual(
            fit(sh.Point(3.2, 0), "street_lamp", path, road, garden)[3], "back"
        )

    def test_try_same_kerb_before_inferring_a_bracket(self):
        road = sh.box(-8, -20, 0, 20)
        foot = sh.box(0, -20, 2, 20)
        wall = sh.union_all([sh.box(2, -20, 9, 20), sh.box(1, -0.5, 2, 0.5)])
        q, _, _, side = fit(sh.Point(0.2, 0), "street_lamp", foot, road, wall)
        self.assertEqual(side, "near")
        self.assertAlmostEqual(q.x, 0.42)
        self.assertGreater(abs(q.y), 0.5)

    def test_bracket_requires_street_facing_masonry_at_lamp_height(self):
        road = sh.box(-8, -20, 0, 20)
        path = sh.box(0, -20, 0.7, 20)
        wall = sh.box(0.7, -20, 12, 20)
        q, angle, _, side = fit(sh.Point(0.2, 0), "street_lamp", path, road, wall)
        self.assertEqual(side, "wall")
        self.assertAlmostEqual(q.x, 0.7)
        for eaves, public, expected in (
            (17, path, True),
            (16, path, False),
            (17, sh.Polygon(), False),
        ):
            self.assertEqual(
                facade_mount(q, angle, 10, [(wall, 10, eaves)], public, wall), expected
            )
        self.assertFalse(facade_mount(q, angle, 10, [], path, wall))
        self.assertFalse(facade_mount(q, -angle, 10, [(wall, 10, 17)], path, wall))

    def test_tree_clearance_uses_trunk_and_collision_radius_not_crown(self):
        def tree(x):
            return [x, 0, 0, 100, 50, -20, 0, 1, 0]

        trees = [tree(0), tree(6), tree(7), tree(1) + [0]]
        self.assertEqual(blocked_trees(trees, sh.box(-10, -10, 0, 10)), [0, 1])

    def test_council_column_on_detached_path(self):
        path = sh.box(0, -10, 2, 10)
        empty = sh.Polygon()
        q, _, arm, _ = fit(sh.Point(1.1, 0), "street_lamp", path, empty, empty)
        self.assertAlmostEqual(q.x, 1.79)
        self.assertAlmostEqual(q.y, 0)
        self.assertEqual(arm, 0.52)
        verge = sh.Point(-1, 0)
        self.assertEqual(fit(verge, "street_lamp", path, empty, empty)[0], verge)

    def test_whole_bin_clears_road_and_unfittable_sites_are_omitted(self):
        path = sh.box(0, -10, 2, 10)
        road = sh.box(-12, -10, 0, 10)
        q, _, _, _ = fit(sh.Point(-1, 0), "waste_basket", path, road, sh.Polygon())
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
