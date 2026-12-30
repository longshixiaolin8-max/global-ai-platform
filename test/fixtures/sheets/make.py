# Makes the Excel fixtures. Needs openpyxl and LibreOffice: python3 test/fixtures/sheets/make.py
import subprocess
from datetime import date, datetime
from pathlib import Path
from openpyxl import Workbook

here = Path(__file__).parent
book = Workbook()

orders = book.active
orders.title = 'Orders'
orders.append(['Bicycle workshop, orders (fictional)'])
orders.append([])
orders.append(['Order', 'Day', 'Customer', 'Repair', 'Price', 'Paid'])
names = ['Ada Brook', 'Nils Holm', 'Wei Lan', 'Rosa Pinto', 'Omar Said', 'Ivy Chen', 'Tom Reed']
repairs = ['new chain', 'brake pads', 'flat tyre', 'wheel straightened', 'new saddle']
for i in range(60):
    orders.append([1001 + i, date(2026, 3, 1 + i // 2), names[i % 7], repairs[i % 5], 18.5 + i, i % 4 != 0])
for row in orders.iter_rows(min_row=4):
    row[1].number_format = 'dd/mm/yyyy'
    row[4].number_format = '#,##0.00\\ "EUR"'

summary = book.create_sheet('Summary')
summary.append(['Figure', 'Value'])
for name, value, form in [('Orders', '=COUNT(Orders!A4:A63)', '0'), ('Income', '=SUM(Orders!E4:E63)', '#,##0.00\\ "EUR"'), ('Share of flat tyres', 0.2, '0%'),
                          ('Counted', datetime(2026, 4, 2, 9, 30), 'yyyy-mm-dd hh:mm')]:
    summary.append([name, value])
    summary.cell(summary.max_row, 2).number_format = form

stock = book.create_sheet('Stock')
stock.append(['Shelf', 'Part', 'Pieces'])
for row in [('A', 'chain', 12), (None, 'brake pad', 40), ('B', 'tube', 25), (None, 'saddle', 3)]: stock.append(row)
stock.merge_cells('A2:A3'); stock.merge_cells('A4:A5')
stock.append([]); stock.append(['Supplier', 'Phone']); stock.append(['Holm Parts', 5550142])
stock.sheet_state = 'hidden'
book.create_sheet('Empty')
book.save(here / 'from-openpyxl.xlsx')
# Saved again by another program, which also works out the formulas.
subprocess.run(['soffice', '--headless', '--convert-to', 'ods', '--outdir', here, here / 'from-openpyxl.xlsx'], check=True)
(here / 'from-openpyxl.xlsx').unlink()
subprocess.run(['soffice', '--headless', '--convert-to', 'xlsx', '--outdir', here, here / 'from-openpyxl.ods'], check=True)
(here / 'from-openpyxl.ods').unlink()
(here / 'from-openpyxl.xlsx').rename(here / 'workshop.xlsx')

book = Workbook()
sheet = book.active
sheet.title = '勤務表'
sheet.append(['氏名', '曜日', '開始', '時間数'])
for row in [('佐藤（架空）', '月', 0.375, 7.5), ('鈴木（架空）', '火', 0.5625, 4)]:
    sheet.append(row)
    sheet.cell(sheet.max_row, 3).number_format = 'h:mm'
sheet.append(['合計', None, None, '=SUM(D2:D3)'])
book.save(here / '勤務表.xlsx')
