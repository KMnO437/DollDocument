"""Read the workbooks' rooted and sculpted head sheets and extract local photos."""
import argparse
from collections import Counter
import json
from pathlib import Path
import posixpath
import re
import unicodedata
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from openpyxl import load_workbook
from openpyxl.utils.cell import coordinate_to_tuple


REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
RADICALS = str.maketrans("⻄⻅⻆⻛⻦⻬⻰", "西见角风鸟齐龙")


def clean(value):
    if not isinstance(value, str):
        return value
    value = re.sub(r"[\u2e80-\u2fdf]", lambda match: unicodedata.normalize("NFKC", match[0]), value.translate(RADICALS))
    return value.strip() or None


def tags(value):
    return [tag.strip() for tag in re.split(r"[/／、]", str(value)) if tag.strip()] if value else []


def read_xml(archive, path):
    return ET.fromstring(archive.read(path))


def workbook_images(archive, sheet_name):
    if "xl/metadata.xml" not in archive.namelist():
        return {}
    sheets = read_xml(archive, "xl/workbook.xml").findall(".//{*}sheet")
    sheet_id = next(sheet.get(REL + "id") for sheet in sheets if sheet.get("name") == sheet_name)
    targets = {entry.get("Id"): entry.get("Target") for entry in read_xml(archive, "xl/_rels/workbook.xml.rels")}
    sheet_path = posixpath.join("xl", targets[sheet_id]) if not targets[sheet_id].startswith("/") else targets[sheet_id].lstrip("/")
    metadata = read_xml(archive, "xl/metadata.xml")
    future = metadata.find("./{*}futureMetadata[@name='XLRICHVALUE']")
    if future is None:
        return {}
    values = metadata.find("./{*}valueMetadata")
    rich = read_xml(archive, "xl/richData/rdrichvalue.xml")
    relations = read_xml(archive, "xl/richData/richValueRel.xml")
    paths = {entry.get("Id"): entry.get("Target") for entry in read_xml(archive, "xl/richData/_rels/richValueRel.xml.rels")}
    output = {}
    for cell in read_xml(archive, sheet_path).findall(".//{*}c[@vm]"):
        position = cell.get("r")
        row, col = coordinate_to_tuple(position)
        if col != 6:
            continue
        count = int(cell.get("vm")) - 1
        value_index = int(values[count].find("./{*}rc").get("v"))
        image_value = int(future[value_index].find(".//{*}rvb").get("i"))
        image_index = int(rich[image_value].find("./{*}v").text)
        link = relations[image_index].get(REL + "id")
        image_path = posixpath.normpath(posixpath.join("xl/richData", paths[link]))
        output[row] = (Path(image_path).suffix, archive.read(image_path))
    return output


def floating_images(sheet):
    """Assign a floating picture to the row that contains most of its height."""
    for picture in sheet._images:
        anchor = picture.anchor
        start = getattr(anchor, "_from", None)
        if start is None or start.col != 5:
            continue
        end = getattr(anchor, "to", None)
        row = start.row + 1
        if end is not None and end.row > start.row:
            coverage = Counter()
            for index in range(start.row, end.row + 1):
                row_height = sheet.row_dimensions[index + 1].height or sheet.sheet_format.defaultRowHeight
                lower = start.rowOff if index == start.row else 0
                upper = end.rowOff if index == end.row else (row_height or 15) * 12700
                coverage[index + 1] = max(0, upper - lower)
            row = coverage.most_common(1)[0][0]
        yield row, (Path(picture.path).suffix, picture._data())


def read_types(sheet, kind, images, output):
    values = sheet.values
    columns = next(values)
    entries = []
    projects = set()
    size_ref = None
    circumference_ref = None
    series = None
    for number, values in enumerate(values, 2):
        row = dict(zip(columns, map(clean, values)))
        if row.get("企划名称"):
            series = row["企划名称"]
            projects.add(series)
            size_ref = row.get("大小")
            circumference_ref = row.get("头围")
        name = row.get("娃名")
        color = tags(row.get("发色"))
        front = tags(row.get("前发发型") or row.get("前发"))
        back = tags(row.get("后发发型") or row.get("后发"))
        photo = None
        identifier = f"{kind}-{number}"
        if number in images:
            extension, content = images[number]
            photo = identifier + extension
            (output / photo).write_bytes(content)
        if not (color or front or back or photo or row.get("具体发色") or row.get("是否有直发头") or row.get("是否有白膜头") or row.get("是否有可换假发后脑勺")):
            continue
        circumference = row.get("头围")
        entries.append({
            "id": identifier, "series": series, "name": name, "size": row.get("大小") or size_ref,
            "head": circumference if circumference is not None else circumference_ref,
            "headReference": circumference is None and circumference_ref is not None,
            "color": color, "front": front, "back": back, "image": photo,
            "colorDetail": row.get("具体发色"),
            "sourceRow": number
        })
    return {"rows": entries, "projectCount": len(projects)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("workbook", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    workbook = load_workbook(args.workbook, data_only=True)
    photos = args.output / "head-images"
    photos.mkdir(parents=True, exist_ok=True)
    catalog = {}
    with ZipFile(args.workbook) as archive:
        for kind, label in (("rooted", "植发头"), ("sculpted", "建模头")):
            sheet = workbook[label]
            pictures = dict(floating_images(sheet))
            pictures.update(workbook_images(archive, label))
            catalog[kind] = read_types(sheet, kind, pictures, photos)
    code = "const headData = " + json.dumps(catalog, ensure_ascii=False, indent=2) + ";\n"
    code += "\nif (typeof module !== 'undefined') module.exports = headData;\n"
    (args.output / "head-data.js").write_text(code, encoding="utf-8")
    print({key: (len(value["rows"]), value["projectCount"]) for key, value in catalog.items()})


if __name__ == "__main__":
    main()
