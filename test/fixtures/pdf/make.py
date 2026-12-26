"""Recreates the PDF fixtures that Chromium does not make. Needs reportlab, pypdf and cryptography. All content is fictional."""
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen.canvas import Canvas

here = Path(__file__).parent
canvas = lambda name: Canvas(str(here / name), pagesize=A4, invariant=1)

# Japanese, Chinese and Korean with fonts that are not embedded: needs the reader's character maps.
c = canvas('cjk-not-embedded.pdf')
for font, text in [('HeiseiKakuGo-W5', '出張の宿泊費は一泊一万二千円を上限とする。'), ('STSong-Light', '员工必须提前三个工作日申请年假。'),
                   ('HYGothic-Medium', '연차 휴가는 3일 전에 신청해야 합니다.')]:
    pdfmetrics.registerFont(UnicodeCIDFont(font))
    c.setFont(font, 12); c.drawString(72, 760, text); c.showPage()
c.save()

# Page 1 is a picture (as from a scanner), page 2 has text.
c = canvas('partly-scanned.pdf')
c.rect(100, 300, 300, 300, fill=1); c.showPage()
c.setFont('Helvetica', 12); c.drawString(72, 760, 'The spare key is kept in the blue cabinet.'); c.showPage()
c.save()
c = canvas('scanned.pdf'); c.rect(100, 300, 300, 300, fill=1); c.showPage(); c.save()

for name, user in [('password.pdf', 'secret'), ('print-restricted.pdf', '')]:
    w = PdfWriter(clone_from=PdfReader(here / 'partly-scanned.pdf'))
    w.encrypt(user, 'owner', algorithm='AES-256'); w.write(here / name)
