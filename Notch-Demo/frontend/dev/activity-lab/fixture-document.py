"""Build the development-only, four-page classification lecture PDF fixture."""

from pathlib import Path

PAGES = (
    (
        "Confusion matrix",
        "Actual and predicted classes form four outcomes.",
        "True positives are correctly detected positives.",
        "False negatives are missed actual positives.",
    ),
    (
        "Actual and predicted positives",
        "Actual positives = true positives + false negatives.",
        "Predicted positives = true positives + false positives.",
        "These totals answer different academic questions.",
    ),
    (
        "Precision",
        "Precision = true positives / predicted positives.",
        "Six true positives and two false positives give 6 / 8.",
        "Precision asks how many positive predictions were correct.",
    ),
    (
        "Recall",
        "Recall = true positives / actual positives.",
        "Six true positives and four false negatives give 6 / 10.",
        "Recall asks how many actual positives were detected.",
    ),
)


def build():
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    pages = []
    for index, lines in enumerate(PAGES, 1):
        page_id = len(objects) + 1
        stream_id = page_id + 1
        pages.append(f"{page_id} 0 R")
        content = ["BT /F1 11 Tf 50 780 Td (NOTCH / SYNTHETIC ACADEMIC FIXTURE) Tj ET"]
        for line_no, line in enumerate(lines):
            safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            content.append(
                f"BT /F1 {18 if line_no == 0 else 12} Tf 50 {700 - line_no * 70} Td ({safe}) Tj ET"
            )
        content.append(
            f"BT /F1 10 Tf 50 50 Td (Sample lecture / Page {index} of {len(PAGES)} / Not instructor approved) Tj ET"
        )
        stream = "\n".join(content).encode("ascii")
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents {stream_id} 0 R >>".encode()
        )
        objects.append(
            f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream"
        )
    objects[1] = (
        f"<< /Type /Pages /Kids [{' '.join(pages)}] /Count {len(PAGES)} >>".encode()
    )
    result = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(len(result))
        result.extend(f"{number} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(result)
    result.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]:
        result.extend(f"{offset:010} 00000 n \n".encode())
    result.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    Path(__file__).with_name("classification-outcomes-synthetic.pdf").write_bytes(
        result
    )


if __name__ == "__main__":
    build()
