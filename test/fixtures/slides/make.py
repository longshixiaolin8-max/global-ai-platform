# Makes the PowerPoint fixtures. Needs python-pptx and LibreOffice: python3 test/fixtures/slides/make.py
import subprocess
from pathlib import Path
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches

here = Path(__file__).parent

show = Presentation()
slide = show.slides.add_slide(show.slide_layouts[0])
slide.shapes.title.text = 'Harbour café, opening plan (fictional)'
slide.placeholders[1].text = 'For the owners\nSpring'

slide = show.slides.add_slide(show.slide_layouts[1])
slide.shapes.title.text = 'What we need'
body = slide.placeholders[1].text_frame
body.text = 'A lease for five years'
line = body.add_paragraph(); line.text = 'Two months of rent as a deposit'; line.level = 1
line = body.add_paragraph(); line.text = 'A licence for tables outside'
slide.notes_slide.notes_text_frame.text = 'Ms Lindqvist at the town hall decides about the tables. Ask her before 12 March.'

slide = show.slides.add_slide(show.slide_layouts[5])
slide.shapes.title.text = 'Cost of the kitchen'
table = slide.shapes.add_table(3, 2, Inches(1), Inches(2), Inches(6), Inches(2)).table
for r, cells in enumerate([('Item', 'Price'), ('Oven', '4,200 EUR'), ('Dishwasher', '1,850 EUR')]):
    for c, text in enumerate(cells): table.cell(r, c).text = text
arrow = slide.shapes.build_freeform(Inches(1), Inches(5))
arrow.add_line_segments([(Inches(3), Inches(5)), (Inches(3), Inches(6))])
arrow.convert_to_shape().text_frame.text = 'Second-hand is possible'

slide = show.slides.add_slide(show.slide_layouts[5])
slide.shapes.title.text = 'Guests we expect'
data = CategoryChartData()
data.categories = ['April', 'May', 'June']
data.add_series('Weekday', (40, 55, 70))
data.add_series('Weekend', (90, 120, 160))
chart = slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(2), Inches(6), Inches(4), data).chart
chart.has_title = True
chart.chart_title.text_frame.text = 'Guests a day'

slide = show.slides.add_slide(show.slide_layouts[6])
slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(1), Inches(1), Inches(2), Inches(2))
show.save(here / 'cafe-plan.pptx')

show = Presentation()
slide = show.slides.add_slide(show.slide_layouts[1])
slide.shapes.title.text = '新入社員研修（架空の会社）'
slide.placeholders[1].text = '初日は午前9時30分に三階の会議室へ集合する。\n持ち物は印鑑と身分証明書。'
slide.notes_slide.notes_text_frame.text = '昼食は会社が用意する。'
show.save(here / 'training.pptx')
# The same slides as another program writes them.
subprocess.run(['soffice', '--headless', '--convert-to', 'odp', '--outdir', here, here / 'training.pptx'], check=True)
(here / 'training.pptx').unlink()
subprocess.run(['soffice', '--headless', '--convert-to', 'pptx', '--outdir', here, here / 'training.odp'], check=True)
(here / 'training.odp').unlink()
(here / 'training.pptx').rename(here / '研修.pptx')
