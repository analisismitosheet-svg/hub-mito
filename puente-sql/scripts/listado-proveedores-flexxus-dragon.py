"""Cruce de proveedores Flexxus (predomina) contra Dragon. Solo lectura (sqlcmd -E, OPENQUERY).

   python -I puente-sql/scripts/listado-proveedores-flexxus-dragon.py proveedores-flexxus-vs-dragon.xlsx
"""
import json, re, subprocess, sys, unicodedata
from collections import defaultdict
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

SALIDA = sys.argv[1]


def sql(q):
    r = subprocess.run(['sqlcmd', '-S', 'localhost', '-E', '-C', '-f', '65001', '-y', '0', '-Q', 'SET NOCOUNT ON; ' + q],
                       capture_output=True, text=True, encoding='utf-8', errors='replace')
    t = ''.join(r.stdout.splitlines()).strip()
    if not t.startswith('['):
        raise SystemExit(r.stdout[:500] + r.stderr[:500])
    return json.loads(t)


fx = sql("""SELECT CODIGOPROVEEDOR, CAST(RAZONSOCIAL AS varbinary(400)) RAZONSOCIAL,
  CAST(NOMBREFANTASIA AS varbinary(400)) NOMBREFANTASIA, CUIT, CONDICIONIVA, CAST(LOCALIDAD AS varbinary(400)) LOCALIDAD, ACTIVO, CODIGOCLASEPROVEEDOR
  FROM OPENQUERY([FLEXXUS], 'SELECT CODIGOPROVEEDOR, RAZONSOCIAL, NOMBREFANTASIA, CUIT, CONDICIONIVA, LOCALIDAD, ACTIVO, CODIGOCLASEPROVEEDOR FROM PROVEEDORES')
  FOR JSON PATH, INCLUDE_NULL_VALUES""")
import base64
for f in fx:
    for c in ('RAZONSOCIAL', 'NOMBREFANTASIA', 'LOCALIDAD'):
        f[c] = base64.b64decode(f[c]).decode('cp1252', 'replace') if f[c] else ''
clases = {r['CODIGOCLASEPROVEEDOR']: base64.b64decode(r['D']).decode('cp1252').strip() for r in sql("""SELECT CODIGOCLASEPROVEEDOR,
  CAST(DESCRIPCION AS varbinary(200)) D FROM OPENQUERY([FLEXXUS], 'SELECT CODIGOCLASEPROVEEDOR, DESCRIPCION FROM CLASESPROVEEDORES') FOR JSON PATH""")}
# Clases de mercaderia (van en Dragon); 000 = sin clasificar; el resto son gastos/servicios
MERCA = {'005', '007', '010', '011', '012', '015', '018', '021', '025'}
ult = {str(r['CODIGOPROVEEDOR']).strip(): r['U'] for r in sql("""SELECT CODIGOPROVEEDOR, CONVERT(char(10), MAX(FECHAIMPUTABLE), 23) U
  FROM OPENQUERY([FLEXXUS], 'SELECT CODIGOPROVEEDOR, FECHAIMPUTABLE FROM CABEZACOMPRAS WHERE ANULADA = 0')
  WHERE FECHAIMPUTABLE <= GETDATE() GROUP BY CODIGOPROVEEDOR FOR JSON PATH""")}
for f in fx:
    f['FECHAULTIMACOMPRA'] = ult.get(str(f['CODIGOPROVEEDOR']).strip(), '')

COLS = "CLCOD, CLNOM, CLCUIT, CLNRODOC, CLLOC, INACTIVOFW"
BASES = [('INDOD', 'mito'), ('MITO', 'mito'), ('VCPD', 'local'), ('FABRICA', 'local')]
dr = {}  # codigo -> datos + bases
for base, donde in BASES:
    if donde == 'local':
        filas = sql(f"SELECT {COLS} FROM DRAGONFISH_{base}.ZooLogic.PROV FOR JSON PATH, INCLUDE_NULL_VALUES")
    else:
        filas = sql(f"SELECT * FROM OPENQUERY([MITO], 'SELECT {COLS} FROM DRAGONFISH_{base}.ZooLogic.PROV') FOR JSON PATH, INCLUDE_NULL_VALUES")
    for f in filas:
        c = (f['CLCOD'] or '').strip()
        if not c:
            continue
        d = dr.setdefault(c, {'codigo': c, 'nombre': (f['CLNOM'] or '').strip(), 'cuit': f['CLCUIT'] or f['CLNRODOC'] or '',
                              'localidad': (f['CLLOC'] or '').strip(), 'bases': []})
        d['bases'].append(base)


def solo_dig(v):
    return re.sub(r'\D', '', str(v or ''))


CUIT_MITO = '30709055883'  # Flexxus lo usa en importaciones y consignaciones


def cuit_ok(d):
    if d == CUIT_MITO:
        return False
    if len(d) != 11 or d[:2] not in ('20', '23', '24', '25', '26', '27', '30', '33', '34'):
        return False
    r = 11 - sum(int(a) * b for a, b in zip(d[:10], [5, 4, 3, 2, 7, 6, 5, 4, 3, 2])) % 11
    return {11: 0, 10: 9}.get(r, r) == int(d[10])


def cuit_lindo(v):
    d = solo_dig(v)
    return f'{d[:2]}-{d[2:10]}-{d[10:]}' if len(d) == 11 else str(v or '').strip()


QUITAR = r'\b(S\.?\s?R\.?\s?L\.?|S\.?\s?A\.?|S\.?\s?A\.?\s?S\.?|S\.?\s?H\.?|SRL|SA|SAS|SH|SOC|SOCIEDAD|DE|DEL|LA|EL|Y)\b'


def nom(v):
    s = unicodedata.normalize('NFKD', str(v or '').upper()).encode('ascii', 'ignore').decode()
    s = re.sub(r'[^A-Z0-9 ]', ' ', s.replace('.', ''))
    s = re.sub(QUITAR.replace('\\.', ''), ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


dr_por_cuit, dr_por_nom = defaultdict(list), defaultdict(list)
for d in dr.values():
    k = solo_dig(d['cuit'])
    if cuit_ok(k):
        dr_por_cuit[k].append(d)
    n = nom(d['nombre'])
    if n:
        dr_por_nom[n].append(d)

usados = set()
filas = []
for f in sorted(fx, key=lambda f: (f['RAZONSOCIAL'] or '').strip().upper()):
    rs = (f['RAZONSOCIAL'] or '').strip()
    if not rs:
        continue
    k = solo_dig(f['CUIT'])
    por_cuit = dr_por_cuit.get(k, []) if cuit_ok(k) else []
    por_nom = [d for d in dr_por_nom.get(nom(rs), []) + dr_por_nom.get(nom(f['NOMBREFANTASIA']), []) if d not in por_cuit]
    por_nom = list({d['codigo']: d for d in por_nom}.values())
    if por_cuit:
        match, via = por_cuit, 'CUIT'
    elif por_nom:
        match, via = por_nom, 'Nombre'
    else:
        match, via = [], ''
    for d in match:
        usados.add(d['codigo'])
    cl = (f['CODIGOCLASEPROVEEDOR'] or '').strip()
    tipo = 'Mercadería' if cl in MERCA else ('Sin clasificar' if cl in ('000', '') else 'Gasto / servicio')
    if not match and tipo == 'Gasto / servicio':
        estado, accion = 'No va en Dragon (gasto)', ''
    elif not match:
        estado, accion = 'Falta en Dragon', ('Dar de alta en Dragon con los datos de Flexxus' if tipo == 'Mercadería'
                                             else 'Clasificar en Flexxus; si es de mercadería, alta en Dragon')
    elif via == 'Nombre':
        estado, accion = 'CUIT distinto / sin CUIT en Dragon', ('Cargar en Dragon el CUIT de Flexxus' if cuit_ok(k) else 'Cruzado por nombre: falta CUIT real en Flexxus y en Dragon')
    elif len(match) > 1:
        estado, accion = 'Duplicado en Dragon', f'Unificar los {len(match)} códigos de Dragon en uno, con razón social de Flexxus'
    elif nom(match[0]['nombre']) != nom(rs):
        estado, accion = 'Nombre distinto', 'Renombrar en Dragon a la razón social de Flexxus'
    else:
        estado, accion = 'OK', ''
    ult = (f['FECHAULTIMACOMPRA'] or '')[:10]
    filas.append([
        str(f['CODIGOPROVEEDOR']).strip(), rs, (f['NOMBREFANTASIA'] or '').strip(), cuit_lindo(f['CUIT']),
        (f['CONDICIONIVA'] or ''), (f['LOCALIDAD'] or '').strip(), 'Sí' if str(f['ACTIVO']) not in ('0', 'False', 'None') else 'No', ult,
        f"{cl} {clases.get(cl, '')}".strip(), tipo, estado, via, ' | '.join(d['codigo'] for d in match), ' | '.join(d['nombre'] for d in match),
        ' | '.join(cuit_lindo(d['cuit']) for d in match), ' | '.join(','.join(d['bases']) for d in match), accion])

solo_dr = []
for d in sorted(dr.values(), key=lambda d: d['nombre'].upper()):
    if d['codigo'] in usados:
        continue
    k = solo_dig(d['cuit'])
    solo_dr.append([d['codigo'], d['nombre'], cuit_lindo(d['cuit']), d['localidad'], ', '.join(d['bases']),
                    'Sin CUIT válido' if not cuit_ok(k) else 'CUIT no está en Flexxus',
                    'Revisar: dar de alta en Flexxus o inactivar en Dragon'])

wb = Workbook()
AZUL = PatternFill('solid', fgColor='1F4E78')
COLOR = {'No va en Dragon (gasto)': 'EDEDED', 'OK': 'E2EFDA', 'Nombre distinto': 'FFF2CC', 'Duplicado en Dragon': 'FCE4D6',
         'CUIT distinto / sin CUIT en Dragon': 'F8CBAD', 'Falta en Dragon': 'DDEBF7'}


def hoja(ws, enc, datos, anchos, col_estado=None):
    ws.append(enc)
    for c in ws[1]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = AZUL; c.alignment = Alignment(wrap_text=True, vertical='center')
    for r in datos:
        r = [re.sub(r'[\x00-\x1f]', ' ', x).strip() if isinstance(x, str) else x for x in r]
        ws.append(r)
        if col_estado is not None and r[col_estado] in COLOR:
            ws.cell(ws.max_row, col_estado + 1).fill = PatternFill('solid', fgColor=COLOR[r[col_estado]])
    for i, a in enumerate(anchos, 1):
        ws.column_dimensions[get_column_letter(i)].width = a
    ws.freeze_panes = 'C2'
    ws.auto_filter.ref = ws.dimensions


ws = wb.active; ws.title = 'Resumen'
cuenta = defaultdict(lambda: [0, 0])
for r in filas:
    cuenta[r[10]][0] += 1
    if r[6] == 'Sí':
        cuenta[r[10]][1] += 1
ws.append(['Proveedores Flexxus vs Dragon — predomina Flexxus']); ws['A1'].font = Font(bold=True, size=14)
ws.append(['Dragon = unión de DRAGONFISH_INDOD, MITO, VCPD y FABRICA (PROV). Cruce por CUIT; si no, por razón social / fantasía.'])
ws.append([])
ws.append(['Estado', 'Proveedores Flexxus', 'De ellos activos', 'Qué hacer'])
for c in ws[4]:
    c.font = Font(bold=True, color='FFFFFF'); c.fill = AZUL
acc = {'OK': 'Nada', 'Nombre distinto': 'Renombrar en Dragon', 'Duplicado en Dragon': 'Unificar códigos en Dragon',
       'CUIT distinto / sin CUIT en Dragon': 'Corregir CUIT en Dragon', 'Falta en Dragon': 'Alta en Dragon (mercadería) o clasificar en Flexxus', 'No va en Dragon (gasto)': 'Nada (proveedor de gastos)'}
for e in ['OK', 'Nombre distinto', 'Duplicado en Dragon', 'CUIT distinto / sin CUIT en Dragon', 'Falta en Dragon', 'No va en Dragon (gasto)']:
    ws.append([e, cuenta[e][0], cuenta[e][1], acc[e]])
    ws.cell(ws.max_row, 1).fill = PatternFill('solid', fgColor=COLOR[e])
ws.append(['Total Flexxus', len(filas), sum(1 for r in filas if r[6] == 'Sí')])
ws.append(['Solo en Dragon (sin par en Flexxus)', len(solo_dr), '', 'Revisar: alta en Flexxus o inactivar en Dragon'])
ws.append(['Códigos distintos en Dragon', len(dr)])
for i, a in enumerate([38, 20, 16, 40], 1):
    ws.column_dimensions[get_column_letter(i)].width = a

hoja(wb.create_sheet('Unificado (Flexxus)'),
     ['Cód. Flexxus', 'Razón social (Flexxus)', 'Fantasía', 'CUIT', 'IVA', 'Localidad', 'Activo', 'Últ. compra', 'Clase Flexxus', 'Tipo', 'Estado',
      'Cruce por', 'Cód. Dragon', 'Nombre en Dragon', 'CUIT en Dragon', 'Bases Dragon', 'Acción'],
     filas, [10, 38, 24, 15, 6, 18, 7, 11, 24, 15, 22, 9, 14, 38, 15, 22, 45], col_estado=10)
hoja(wb.create_sheet('Solo en Dragon'),
     ['Cód. Dragon', 'Nombre en Dragon', 'CUIT', 'Localidad', 'Bases', 'Motivo', 'Acción'],
     solo_dr, [14, 40, 15, 18, 26, 24, 45])
wb.save(SALIDA)
print({k: v for k, v in cuenta.items()}, 'solo_dragon', len(solo_dr), 'dragon', len(dr), 'flexxus', len(filas))
