"""Small deterministic fixtures. No city download needed."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import shapely as sh
from estates import detect, fit_grade
from points import cloud, windows
from refine import pilot_cells, sections, vegetation
from roofs import choose, inside, raised_section, values
from survey import pilots


class Reconstruction(unittest.TestCase):
    house = sh.box(0, 0, 16, 8)
    xy = np.array(
        [(x, z) for x in np.arange(0.5, 16, 0.5) for z in np.arange(0.5, 8, 0.5)]
    )

    def sample(self, profile):
        return np.column_stack(
            (
                self.xy,
                40 + values(profile, np.array(self.house.exterior.coords), self.xy),
            )
        )

    def test_estate_grade(self):
        y, x = np.mgrid[-80:81, -80:81]
        hill = 110 + x * 0.12 + y * 0.04
        earthworks = hill.copy()
        earthworks[76:85, 76:85] += 3
        estimate = fit_grade(earthworks)
        self.assertLess(abs(estimate[80, 80] - 110), 0.1)
        self.assertAlmostEqual(estimate[80, 96] - estimate[80, 64], 3.84, delta=0.1)

    def test_estate_evidence(self):
        houses = np.array(
            [sh.box(320000 + i * 7, 670000, 320006 + i * 7, 670008) for i in range(9)]
        )
        roads = sh.STRtree([sh.LineString([(320000, 669990), (320100, 669990)])])
        for relief, expected in [(0.0, 0), (0.1, 1), (6.0, 0)]:

            def model(x, y, layer="DTM", relief=relief):
                return np.full(x.shape, 100.0 + (relief if layer == "DSM" else 0))

            with patch("estates.heights", side_effect=model):
                _, groups = detect(houses, roads)
                self.assertEqual(len(groups), expected)
                self.assertFalse(detect(houses[:4], roads)[1])

    def test_survey_selection(self):
        for hip in (0, 40):
            returns = self.sample([2, 120, 40, 90, hip])
            returns[::17, 2] += 16  # tree overhang
            bad = self.sample([1, 94, 0, 90, 0])
            with patch("roofs.samples", side_effect=[bad, returns]):
                profile, report = choose(self.house, 40, 106, 1, "", {})
                self.assertEqual(profile, [2, 120, 40, 90, hip])
                self.assertLess(report[-1], report[-2])
            with patch("roofs.samples", return_value=returns):
                profile, _ = choose(self.house, 40, 106, 1, "", {})
                self.assertEqual(profile[0], 1)

    def test_holes_and_low_returns(self):
        g = self.house.difference(sh.box(4, 2, 8, 6))
        pts = np.array([[6, 3, 70], [3, 3, 41], [2, 3, 52], [18, 6, 52]])
        np.testing.assert_array_equal(inside(g, 40, pts), [[2, 3, 12]])

    def test_clipped_sections(self):
        pieces = [sh.box(0, 0, 9, 8), sh.box(8.8, 0, 16, 8)]
        inv = SimpleNamespace(
            parts=[(pieces[0], {"height": "6"}), (pieces[1], {"height": "12"})],
            part_index=sh.STRtree(pieces),
        )
        with patch("refine.choose", return_value=(None, ["sparse"])):
            result = sections(inv, self.house, 40, 95, 1)
        self.assertEqual([part[1][1] for part in result], [60, 120])
        polys = [
            sh.Polygon(np.array(rings[0]).reshape(-1, 2) / 10) for rings, _ in result
        ]
        self.assertTrue(sh.union_all(polys).equals(self.house))
        self.assertEqual(polys[0].intersection(polys[1]).area, 0)

    def test_sparse_and_spire(self):
        with patch("roofs.samples", return_value=np.array([[7, 3, 72]])):
            self.assertEqual(choose(self.house, 40, 87, 1, "", {}), (None, ["sparse"]))
            self.assertIsNone(raised_section(self.house, 40, 9))

    def test_gap_and_failure_are_distinct(self):
        cloud.cache_clear()
        with patch("points.catalogue", return_value={}):
            self.assertIsNone(cloud(0, 0))
        cloud.cache_clear()
        with (
            patch("points.catalogue", return_value={"NT1079_4PPM_LAS_PHASE5.laz": 1}),
            self.assertRaises(ValueError),
        ):
            cloud(0, 0)
        cloud.cache_clear()

    def test_boundaries(self):
        self.assertEqual(pilot_cells(pilots[0]), [667, 668, 707, 708])
        self.assertEqual(len(list(windows((-7501, -2501, -7499, -2499)))), 4)

    def test_duplicated_trunks(self):
        rows = [[0, 0, 50, 110, 30, 0, 0, 1, 100], [0, 0, 50, 110, 30, 0, 0, 1, 101]]
        with patch("refine.windows", return_value=[]):
            result = vegetation(rows, ({(5, 0)}, {(5, 1)}), 5)
        self.assertEqual(result["duplicates"], 1)
        self.assertEqual(rows[1][9], 0)
        self.assertEqual(len(rows[0]), 9)


if __name__ == "__main__":
    unittest.main()
