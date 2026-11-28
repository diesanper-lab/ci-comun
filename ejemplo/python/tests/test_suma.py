import unittest

from ejemplo import suma


class Suma(unittest.TestCase):
    def test_suma(self) -> None:
        self.assertEqual(suma(2, 3), 5)
