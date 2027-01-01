"""Reproduce the 26 delivered HCP images using the original Pillow/Arial setup.

Run separately from portable Node tests. Font rasterizers vary across platforms.
All generated output is confined to a temporary directory.
"""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
ASSETS = Path('assets/hcp')


def main():
    if not __debug__:
        raise RuntimeError('Run without -O so assertions are enabled')
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        script = tmp / 'scripts/render-hcp.py'
        script.parent.mkdir()
        shutil.copyfile(ROOT / 'scripts/render-hcp.py', script)
        subprocess.run([sys.executable, '-B', script, ROOT / ASSETS / 'geometry.json'], check=True)
        reference, result = ROOT / ASSETS, tmp / ASSETS
        labels = json.loads((reference / 'labels.json').read_text(encoding='utf-8'))
        assert labels == json.loads((result / 'labels.json').read_text(encoding='utf-8'))
        assert len(labels) == 26 and sum(len(face['labels']) for face in labels) == 62
        for face in labels:
            name = f"face-{face['id']:02d}.png"
            with Image.open(reference / name) as original, Image.open(result / name) as generated:
                assert original.size == generated.size
                assert ImageChops.difference(original, generated).getbbox(alpha_only=False) is None, name
        print('HCP: all 62 label records and all RGBA pixels on 26 PNG faces reproduced.')


if __name__ == '__main__':
    main()
