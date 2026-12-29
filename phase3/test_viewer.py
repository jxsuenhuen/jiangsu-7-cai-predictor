import pathlib
import re
import unittest

HTML = pathlib.Path(__file__).with_name("four-algorithm.html").read_text(encoding="utf-8")

class FourAlgorithmViewerTests(unittest.TestCase):
    def test_four_method_keys_and_labels_are_fixed(self):
        expected = [
            "key:'reference',name:'正式版首注'",
            "key:'main',name:'原 AI 主注'",
            "key:'C1',name:'C1 新模型'",
            "key:'pool_first',name:'同池随机对照'",
        ]
        positions = [HTML.index(item) for item in expected]
        self.assertEqual(positions, sorted(positions))
        self.assertEqual(len(re.findall(r"key:'(?:reference|main|C1|pool_first)'", HTML)), 4)

    def test_reads_seal_and_summary_from_research_branch(self):
        self.assertIn("/research/js7-phase3/phase3/", HTML)
        self.assertIn("summary.json", HTML)
        self.assertIn("seals/'+issue+'.json", HTML)
        self.assertIn("outcomes/'+issue+'.json", HTML)

    def test_read_only_and_no_prediction_generation(self):
        self.assertIn("只读展示研究分支已封存记录", HTML)
        self.assertNotIn("Math.random", HTML)
        self.assertNotIn("生成号码", HTML)

if __name__ == "__main__":
    unittest.main()
