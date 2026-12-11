from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import pymupdf

from exam2pdf.latex import snap_to_figure


class SnapToFigureTests(TestCase):
    def test_ignores_enclosing_drawing_cluster_and_keeps_figure_label(self):
        figure_words = [
            pymupdf.Rect(105, 208, 125, 220),
            pymupdf.Rect(135, 208, 145, 220),
            pymupdf.Rect(155, 208, 185, 220),
            pymupdf.Rect(195, 208, 200, 220),
        ]
        page = SimpleNamespace(
            rect=pymupdf.Rect(0, 0, 600, 800),
            get_text=lambda _: [
                (*word, text, 0, 1, index)
                for index, (word, text) in enumerate(
                    zip(figure_words, ("This", "is", "nearby", "text."))
                )
            ],
        )
        figure = pymupdf.Rect(100, 100, 200, 200)
        enclosing_cluster = pymupdf.Rect(50, 90, 400, 260)
        label = pymupdf.Rect(205, 140, 215, 150)

        with patch(
            "exam2pdf.latex._page_objects",
            return_value=([figure], [enclosing_cluster], [label, *figure_words]),
        ):
            snapped = snap_to_figure(page, pymupdf.Rect(80, 90, 220, 220))

        self.assertEqual(
            tuple(round(value, 1) for value in snapped),
            (96.0, 96.0, 219.0, 204.0),
        )
