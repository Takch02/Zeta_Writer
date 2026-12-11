"""Optional build tool. Icons are shipped with the unpacked extension."""
from PIL import Image, ImageDraw
from pathlib import Path
for size in [16,32,48,128]:
    im=Image.new('RGBA',(512,512))
    d=ImageDraw.Draw(im)
    d.rounded_rectangle((0,0,511,511),radius=142,fill='#5F47DA')
    d.polygon([(103,129),(355,129),(355,177),(209,323),(340,323),(340,387),(93,387),(93,336),(238,191),(103,191)],fill='white')
    d.polygon([(378,199),(397,238),(440,257),(397,275),(378,317),(359,275),(317,257),(359,238)],fill='#C2FFCE')
    im.resize((size,size),Image.Resampling.LANCZOS).save(Path(__file__).resolve().parents[1]/'extension'/'icons'/f'{size}.png')
