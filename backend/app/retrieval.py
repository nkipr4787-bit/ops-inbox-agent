"""Small, inspectable BM25 index over the store's Markdown sections."""

import math
import re
from collections import Counter
from pathlib import Path

from .schemas import Source

STOP = set(
    """a an and are as at be before by can could do for from have hi i if in is it me my of on
    or our please so team that the their this to us we will with would you your""".split()
)


def tokens(text: str) -> list[str]:
    return [w.removesuffix("s") for w in re.findall(r"[a-z]{2,}", text.lower()) if w not in STOP]


def read_sections(directory: Path):
    for file in sorted(directory.glob("*.md")):
        title, *sections = file.read_text(encoding="utf-8").split("\n## ")
        for section in sections:
            heading, snippet = section.strip().split("\n", 1)
            yield Source(
                doc=file.name,
                chunk=re.sub("[^a-z0-9]+", "-", heading.lower()).strip("-"),
                title=title.removeprefix("# ").strip(),
                snippet=snippet,
            )


class KnowledgeBase:
    def __init__(self, directory: Path):
        self.sources = list(read_sections(directory))
        self.terms = [Counter(tokens(f"{s.title} {s.chunk} {s.snippet}")) for s in self.sources]
        self.average = sum(t.total() for t in self.terms) / len(self.terms)
        frequencies = Counter(term for t in self.terms for term in t)
        self.idf = {
            term: math.log(1 + (len(self.terms) - n + 0.5) / (n + 0.5))
            for term, n in frequencies.items()
        }

    def search(self, query: str, *docs: str) -> list[tuple[Source, float]]:
        """Optionally limit candidates to approved policy documents for a given intent."""
        words = Counter(tokens(query))
        hits = []
        for source, tf in zip(self.sources, self.terms, strict=True):
            if docs and source.doc not in docs:
                continue
            k1, b = 1.5, 0.75
            norm = k1 * (1 - b + b * tf.total() / self.average)
            score = sum(
                self.idf[w] * (k1 + 1) * tf[w] * min(n, 3) / (tf[w] + norm)
                for w, n in words.items()
                if w in tf
            )
            hits.append((source, score))
        return sorted(hits, key=lambda h: h[1], reverse=True)


KB = KnowledgeBase(Path(__file__).resolve().parents[1] / "kb")
