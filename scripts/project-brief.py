# /// script
# requires-python = ">=3.11"
# dependencies = ["reportlab>=4.2,<5", "fonttools>=4.55,<5", "brotli>=1.1,<2", "qrcode>=8,<9"]
# ///
"""Build the two-page print companion from the same SVGs as project.html.

Run npm run booklet with uv and librsvg installed. The web build can use the
checked-in document without either of those tools.
"""
import json
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import qrcode
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont as Face
from reportlab.pdfgen.canvas import Canvas

PUBLIC = Path(__file__).resolve().parents[1] / 'public'
ASSETS = PUBLIC / 'project'
WEB = 'https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/'
REPO = 'https://github.com/HarshalRane04/parcel-studio-y4-28'
STORY = WEB + 'project.html'
WIDTH, HEIGHT = A4
PAPER, INK, MOSS, DIM = '#FFFDF8', '#113A31', '#17654C', '#435E54'
MIST, RULE, GOLD = '#EFF3EA', '#BDCDBE', '#904016'
LEFT, RIGHT = 38, WIDTH - 38


def prepare(folder):
    for weight in (400, 550, 670, 750):
        font = TTFont(ASSETS / 'dm-sans.woff2')
        instantiateVariableFont(font, {'wght': weight}, inplace=True)
        font.flavor = None
        name = 'DMSans' + str(weight)
        font['name'].setName(name, 6, 3, 1, 1033)
        path = folder / (name + '.ttf')
        font.save(path)
        pdfmetrics.registerFont(Face(name, str(path)))
    html = (PUBLIC / 'project.html').read_text()
    plots = re.findall(r'<svg [^>]*aria-label="Residential garden court [^>]*>.*?</svg>', html, re.S)
    assert len(plots) == 2, 'Check the two retained-site drawings'
    for i, svg in enumerate(plots):
        (folder / f'site{i}.svg').write_text(svg)
    data = json.loads(re.search(r'<script [^>]*id="project-data"[^>]*>(.*?)</script>', html, re.S)[1])
    drawings = [d['id'] for d in data['designs']] + ['step-1-cut', 'access-main-1', 'access-side-1']
    for source in [ASSETS / (n + '.svg') for n in drawings] + list(folder.glob('*.svg')):
        subprocess.run(['rsvg-convert', '-w', '1520' if source.stem == 'step' else '820', '-a',
                        '-o', str(folder / (source.stem + '.png')), str(source)], check=True)
    return data


def rect(x, top, w, h, fill):
    pdf.setFillColor(HexColor(fill))
    pdf.rect(x, HEIGHT-top-h, w, h, stroke=0, fill=1)


def line(top, x=LEFT, end=RIGHT, color=RULE, width=.55):
    rect(x, top, end-x, width, color)


def words(x, top, s, size=11, weight=400, color=INK, align='left', limit=None):
    face = 'DMSans'+str(weight)
    w = pdfmetrics.stringWidth(s, face, size)
    if limit:
        assert w <= limit, (s, w, limit)
    origin = x-({'center': .5, 'right': 1}.get(align, 0) * w)
    assert origin >= 0 and origin+w < WIDTH, (s, origin+w)
    pdf.setFont(face, size)
    pdf.setFillColor(HexColor(color))
    pdf.drawString(origin, HEIGHT-top, s)
    return w


def paragraph(x, top, s, w, size=11, lead=15.2, color=DIM, lines=5):
    rows = []
    for token in s.split():
        if rows and pdfmetrics.stringWidth(rows[-1]+' '+token, 'DMSans400', size) <= w:
            rows[-1] += ' ' + token
        else:
            rows.append(token)
    assert len(rows) <= lines, (s, rows)
    for i, row in enumerate(rows):
        words(x, top+lead*i, row, size, color=color, limit=w)
    return top+lead*(len(rows)-1)


def link(x, top, label, url, size=10):
    w = words(x, top, label, size, 670, MOSS)
    line(top+2, x, x+w, MOSS, .6)
    pdf.linkURL(url, (x, HEIGHT-top-5, x+w, HEIGHT-top+size+2), relative=0, thickness=0)


def image(name, x, top, width, height, url=None):
    picture = ImageReader(str(tmp / (name+'.png')))
    w, h = picture.getSize()
    scale = min(width/w, height/h)
    w, h = w*scale, h*scale
    pdf.drawImage(picture, x+(width-w)/2, HEIGHT-top-height+(height-h)/2, w, h, mask='auto')
    if url:
        pdf.linkURL(url, (x, HEIGHT-top-height, x+width, HEIGHT-top), thickness=0)


def qr(right, top, dim, url):
    code = qrcode.QRCode(border=4, error_correction=qrcode.constants.ERROR_CORRECT_M)
    code.add_data(url)
    grid = code.get_matrix()
    unit = dim / len(grid)
    rect(right-dim, top, dim, dim, '#FFFFFF')
    for y, row in enumerate(grid):
        for x, dot in enumerate(row):
            if dot:
                rect(right-dim+x*unit, top+y*unit, unit+.02, unit+.02, INK)
    pdf.linkURL(url, (right-dim, HEIGHT-top-dim, right, HEIGHT-top), thickness=0)


def page(n, label):
    rect(0, 0, WIDTH, HEIGHT, PAPER)
    words(LEFT, 39, 'Parcel Studio', 15.5, 750)
    words(160, 38, label, 9, 550, DIM)
    words(RIGHT, 38, f'0{n}  /  02', 9.4, 670, MOSS, 'right')
    line(53, color=INK, width=1)
    line(789)
    link(LEFT, 811, 'Harshal Rane', 'https://harshalrane.me', 9.5)
    words(117, 811, 'Bangkok, Thailand    /    Y.4-28', 9.5, 550, DIM)
    link(403, 811, 'Project story', STORY, 9.5)
    link(500, 811, 'Source code', REPO, 9.5)


def first():
    page(1, 'A land feasibility study')
    words(LEFT, 98, 'WANG THONGLANG     /     SOI 13', 9, 670, MOSS)
    words(LEFT, 149, 'What fits on', 36, 750)
    words(LEFT, 191, 'a 365 m² plot?', 36, 750, MOSS)
    paragraph(LEFT, 226, 'I built Parcel Studio to help a landowner decide which idea to take to an architect. I started with a request for 200 m² of housing and a street whose legal edges still need a survey.', 215, 11.3, 15.7, lines=7)
    link(LEFT, 339, 'Explore the 3D model', WEB+'?plot=B&design=step', 11)
    image('step', 256, 77, 325, 258, WEB+'?plot=B&design=step')
    words(414, 339, 'Stepped block    /    80 + 80 + 40 m²', 9.5, 550, DIM, 'center')
    line(370)
    words(LEFT, 403, 'Four ways to reach 200 m²', 21, 750)
    words(RIGHT, 402, 'Illustrative redevelopment', 9.5, 550, DIM, 'right')
    designs = study['designs']
    assert [d['id'] for d in designs] == ['low','step','court','pavilion']
    assert all(d['total']==200 and d['overlap']>0 for d in designs)
    names = ['Garden block', 'Stepped block', 'Side court', 'Pavilion']
    for i, design in enumerate(designs):
        x = LEFT+i*(RIGHT-LEFT)/4
        width = (RIGHT-LEFT)/4
        image(design['id'], x+3, 414, width-6, 85, WEB+'?plot=B&design='+design['id']+'&view=floors')
        words(x+width/2, 513, f'0{i+1}    '+names[i], 10.2, 670, INK, 'center')
    cols = [LEFT+7, 237, 342, 453, RIGHT-7]
    rect(LEFT, 532, RIGHT-LEFT, 23, MIST)
    for row in range(5):
        if not row:
            data = ['Design', 'Height', 'Open ground', 'Smallest studio', 'Roof overlap']
        else:
            d = designs[row-1]
            area = min(room['net'] for floor in d['levels'] for room in floor['rooms'])
            data = [d['name'], f"{d['height']:.1f} m", f"{d['open']} m²", f"{area:.2f} m²", f"{d['overlap']:.2f} m²"]
        for i, cell in enumerate(data):
            words(cols[i], 547+row*23, cell, 9.5 if not row else 10.2, 670 if not row else 550,
                  GOLD if i==4 and row else INK, 'right' if i else 'left')
        line(555+row*23)
    words(LEFT, 682, 'Every option crosses a mapped roof.', 16, 670, GOLD)
    paragraph(LEFT, 705, 'Even the smallest intersection measures 3.94 m². With existing buildings kept, neither site-specific layout found space for both the building and a 1.5 m pedestrian approach. I would check the roof positions, street limits and access rights before proceeding.', 413, 10.6, 14.2, lines=5)
    qr(RIGHT, 665, 79, STORY)
    words(RIGHT-39.5, 756, 'Open the study', 8.8, 550, MOSS, 'center')
    words(LEFT, 774, 'Source basis    /    Bangkok road register 3466 and archived municipal roof comparisons. Plot boundaries are illustrative.', 8.5, 400, DIM)
    pdf.showPage()


def second():
    page(2, 'Daily design and site reviews')
    words(LEFT, 107, 'From brief to site visit', 33, 750)
    paragraph(LEFT, 136, 'Save a design before changing it. Compare the two options, share a measured drawing and give each open question an owner and a due date.', 423, 11.4, 16, lines=3)
    qr(RIGHT, 69, 77, STORY+'#practice')
    words(RIGHT-38.5, 157, 'Try the examples', 8.7, 550, MOSS, 'center')

    def section(top, role, title, copy, label, href):
        line(top)
        words(LEFT, top+27, role, 9, 670, MOSS)
        words(LEFT, top+53, title, 16.3, 750, limit=312)
        last = paragraph(LEFT, top+75, copy, 297, 10.8, 14.6, lines=6)
        link(LEFT, max(top+153,last+20), label, WEB+href, 10)

    assert study['planting'][1][1]['planted']==142 and study['planting'][1][0]['planted']==137
    section(181, '01    /    ARCHITECT', 'Can the entry take more paving?',
            'Add 2 m² of paving on Soi 13. The stepped block leaves 142 m² of planting, half a square metre below its modeled requirement. The garden block still meets the test. Compare the plans and export the floor outlines in metres for CAD.',
            'Test the change', '?plot=B&design=step&panel=compare#study=1&paving=2')
    image('step-1-cut', 354, 193, 203, 138, WEB+'?plot=B&design=step&view=floors&floor=1&cut=1')
    words(456, 344, 'Ground floor   /   Two studios and a stair', 9, 550, DIM, 'center')

    section(365, '02    /    PROPERTY DEVELOPER', 'Which plot deserves a closer look?',
            'Keep the mapped buildings on two 365 m² plots. The garden court reaches 200 m² over two floors on Thep Sena. At Soi 13 the search found no fit with the required approach. Shortlist Thep Sena and verify the assumed 4 m street width.',
            'Compare the two plots', '?plot=A&design=local-court&view=plan&panel=compare&against=B')
    rect(357, 397, 199, 104, MIST)
    for i, name in enumerate(['Soi 13', 'Thep Sena']):
        image('site'+str(i), 357+i*100, 397, 99, 104)
        words(407+i*100, 517, name, 9.3, 670, DIM, 'center')
    words(456, 533, 'Same scale    /    Gray marks existing roofs', 8.5, 400, DIM, 'center')
    gates = [c for c in study['cases'] if c['homes']==1]
    assert [(g['gate'],g['areas'][0]) for g in gates]==[('main',22.79),('side',34.81)]
    section(549, '03    /    SITE TEAM', 'Does the gate work on the ground?',
            'One home at Lat Phrao 71 has 22.79 m² usable from the main road, or 34.81 m² with the assumed side gate. Both routes need a survey. Check rights of entry, delivery clearance, drainage and busy entrances. Bring the visit file back to review each measurement.',
            'Prepare a field visit', '?plot=CORNER-71&panel=units&homes=1&gate=side&storeys=2&review=field')
    for i, g in enumerate(gates):
        image('access-'+g['gate']+'-1', 355+i*104, 584, 99, 89)
        words(404+i*104, 687, ['Main road','Assumed side'][i], 9.3, 670, DIM, 'center')
        words(404+i*104, 703, f"{g['areas'][0]:.2f} m²", 11.5, 670, MOSS, 'center')
    line(738)
    words(LEFT, 756, 'These concepts require a title survey, local permit review and detailed architectural and engineering design.', 9, 550, DIM)
    words(LEFT, 772, 'Map data © OpenStreetMap contributors and Overture Maps Foundation, ODbL 1.0. Illustrations show modeled scenarios.', 8.6, 400, DIM)
    pdf.showPage()


if __name__ == '__main__':
    with TemporaryDirectory() as folder:
        tmp = Path(folder)
        study = prepare(tmp)
        pdf = Canvas(str(ASSETS/'brief.pdf'), pagesize=A4, pageCompression=1, invariant=1)
        pdf.setTitle('Parcel Studio | A Bangkok land study')
        pdf.setAuthor('Harshal Rane')
        pdf.setSubject('An interactive site feasibility project in Bangkok, Thailand')
        first()
        second()
        pdf.save()
