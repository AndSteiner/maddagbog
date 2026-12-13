import json, sys, openpyxl
src, out = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(src, read_only=True)
rows = wb['Data_Table'].iter_rows(values_only=True)
h = next(rows)
for _ in range(3): next(rows)
idx = {c: i for i, c in enumerate(h)}
cols = {"k": "Energi (kcal)", "fru": "Fruktose", "glu": "Glukose", "sor": "Sorbitol", "man": "Mannitol"}
def v(x):
    if x is None or x == "NULL" or x == "": return None
    try: return round(float(x), 2)
    except: return None
data = []
for r in rows:
    if not r[0]: continue
    row = [r[0]] + [v(r[idx[c]]) for c in cols.values()]
    if row[1] is None: continue
    data.append(row)
json.dump({"source": "Frida 5.5, DTU Fødevareinstituttet (frida.fooddata.dk)", "cols": ["n"] + list(cols), "rows": data},
          open(out, "w"), ensure_ascii=False, separators=(",", ":"))
n = len(data)
print(n, "foods;", "fructose:", sum(r[2] is not None for r in data), "sorbitol:", sum(r[4] is not None for r in data), "mannitol:", sum(r[5] is not None for r in data))
