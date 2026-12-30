# Makes the Word fixtures. Needs python-docx: python3 test/fixtures/word/make.py
from pathlib import Path
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

here = Path(__file__).parent

def field(parent, name, **values):
    element = OxmlElement(name)
    for key, value in values.items(): element.set(qn(f'w:{key}'), str(value))
    parent.append(element)
    return element

def numbering(document, levels):
    """Adds a numbered list to the document and returns its id."""
    root = document.part.numbering_part.element
    abstract = OxmlElement('w:abstractNum'); abstract.set(qn('w:abstractNumId'), '90')
    for depth, (kind, text) in enumerate(levels):
        level = field(abstract, 'w:lvl', ilvl=depth)
        field(level, 'w:start', val=1); field(level, 'w:numFmt', val=kind); field(level, 'w:lvlText', val=text)
    root.insert(0, abstract)
    num = field(root, 'w:num', numId=90); field(num, 'w:abstractNumId', val=90)
    return 90

def numbered(paragraph, num, depth):
    p = field(paragraph._p.get_or_add_pPr(), 'w:numPr')
    field(p, 'w:ilvl', val=depth); field(p, 'w:numId', val=num)
    return paragraph

d = Document()
d.add_heading('Rental agreement (fictional)', 0)
n = numbering(d, [('decimal', '%1.'), ('decimal', '%1.%2'), ('lowerLetter', '(%3)')])
for depth, text in [(0, 'Rooms'), (1, 'The studio is on the second floor.'), (1, 'Two keys are handed over:'), (2, 'one for the street door,'),
                    (2, 'one for the studio.'), (0, 'Payment'), (1, 'The rent is 780 euros a month.'), (1, 'A late payment costs 15 euros.')]:
    numbered(d.add_paragraph(text), n, depth)
d.add_heading('Equipment', 1)
t = d.add_table(rows=0, cols=3)
for row in [('Item', 'Number', 'Value'), ('Folding chair', '24', '18 EUR'), ('Projector', '1', '640 EUR')]:
    cells = t.add_row().cells
    for cell, text in zip(cells, row): cell.text = text
p = d.add_paragraph('Notice must be given ')
gone = field(p._p, 'w:del', id=1, author='A'); r = field(gone, 'w:r'); field(r, 'w:delText').text = 'one month'
new = field(p._p, 'w:ins', id=2, author='A'); r = field(new, 'w:r'); field(r, 'w:t').text = 'three months'
p.add_run(' before moving out.')
p.add_run(' This sentence is hidden.').font.hidden = True
d.sections[0].header.paragraphs[0].text = 'Page header'
d.save(here / 'rental-agreement.docx')

d = Document()
d.add_heading('貸出規程（架空の図書室）', 0)
n = numbering(d, [('decimal', '第%1条'), ('japaneseCounting', '%2')])
for depth, text in [(0, '本の貸出は一人五冊までとする。'), (0, '貸出の期間は次のとおりとする。'), (1, '一般の本は三週間'), (1, '雑誌は五日間'), (0, '返却が遅れた者は、遅れた日数だけ新たに借りることができない。')]:
    numbered(d.add_paragraph(text), n, depth)
p = d.add_paragraph('受付は'); run = field(p._p, 'w:r'); ruby = field(run, 'w:ruby')
field(field(field(ruby, 'w:rt'), 'w:r'), 'w:t').text = 'しらかば'
field(field(field(ruby, 'w:rubyBase'), 'w:r'), 'w:t').text = '白樺'
p.add_run('館の一階にある。')
d.save(here / '貸出規程.docx')
