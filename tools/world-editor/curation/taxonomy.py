"""The plan contains requests, not generated assets."""

from collections.abc import Iterator
from hashlib import sha256

STYLES = {
    "classic": "storybook limestone, slate roofs, vermilion heraldry and gold details",
    "coast": "sunlit limewash, terracotta, sea-glass turquoise and olive green",
    "jade": "layered green ceramic tiles, warm lacquered wood and brass fretwork",
    "alpine": "carved fir, steep shingles, pale granite, indigo and snowy highlights",
}

SUBJECTS = {
    "architecture": """
castle keep,watchtower,battlement wall,city gate,merchant house,noble manor,
guildhall,bell tower,wayside shrine,cathedral,observatory,library,guardhouse,
townhouse,tavern,boathouse,cottage,windmill,watermill,palace pavilion,
courtyard arcade,monastery,lighthouse,wizard spire,hunting lodge
""",
    "garden": """
stone fountain,hedge arch,rose trellis,birdbath,topiary tree,tiered planter,
wisteria arbor,stone bench,clay flowerpot,gazebo,hedge corner,ivy fence,
lotus basin,sundial,knot garden bed,boxwood border,grape pergola,orchard ladder,
ornamental pond,herb spiral,rose bush,birdhouse,terrace stairs,garden gate,flower basket
""",
    "props": """
street lantern,road sign,cauldron,rope coil,treasure chest,oak barrel,grain sack,
wooden crate,tool rack,water bucket,pitcher,flagpole,bronze bell,fire bowl,
hay bale,wood pile,wicker basket,washer tub,milestone,iron anchor,
signal beacon,travel trunk,clay amphora,tapestry stand,stone pedestal
""",
    "nature": """
fir tree,birch tree,oak tree,blossom tree,weeping willow,cypress tree,cedar tree,
apple tree,pine sapling,fallen log,tree stump,mossy boulder,granite crag,
river pebble cluster,fern clump,reeds,tall grass tuft,broadleaf shrub,flowering meadow tuft,
mushroom cluster,driftwood,thorn bush,crystal outcrop,coral cluster,twisted dead tree
""",
    "market": """
market stall,fish counter,fruit barrow,bread shelves,pottery booth,spice stand,
cloth merchant tent,herbalist wagon,butcher block,vegetable stand,flower cart,
cheese wheel stack,grain bin,spice jar group,folding canopy,bookstall,
rug display,market scales,empty vendor cart,timber kiosk,melon crate,
tea table,honey stand,fabric roll stack,jewelry display
""",
    "industry": """
blacksmith forge,anvil,smelting furnace,pottery kiln,loom,spinning wheel,
wood sawbench,logging sled,hoist crane,mine entrance,ore wagon,water wheel,
grain silo,bakery oven,brew kettle,oil press,grindstone,vineyard press,
beehive,hay barn,drying rack,charcoal mound,threshing shed,wind pump,workshop
""",
    "civic": """
town well,public clock,notice board,city monument,lion statue,obelisk,
sentry kiosk,busker stage,schoolhouse,town hall,healing hall,bathhouse,
fire station,granary,post office,cistern,aqueduct arch,canal lock,
covered walkway,stable,horse trough,lantern tower,city map relief,assembly podium,archives
""",
    "transport": """
stone bridge,rope bridge,timber bridge,drawbridge,mooring post,dock module,
cargo skiff,rowboat,ferry,sailboat,fishing boat,longboat,river barge,
horse cart,covered wagon,ox cart,carriage,snow sleigh,handcart,quay stairs,
harbor bollard,boat ramp,jetty end,gangway,hitching rail
""",
    "ruins": """
broken arch,fallen column,cracked statue,ruined keep,abandoned gate,mossy stairs,
shattered fountain,ancient altar,collapsed wall,ruined cottage,dead shrine,
carved monolith,buried doorway,stone circle,sunken pillar,broken bridge,
weathered sarcophagus,abandoned camp,ivy tower,forgotten well,stone idol,
ruined aqueduct,old tomb,cracked stone slab,ruined bell tower
""",
    "interiors": """
dining table,writing desk,wooden chair,royal throne,canopy bed,bunk bed,
bookcase,display cabinet,standing mirror,armoire,footstool,fireplace,
chandelier,room divider,weapon stand,pantry shelves,cooking hearth,lectern,
altar table,trestle table,harp,tea cabinet,cushioned sofa,bedside table,bath tub
""",
}
VARIANTS = {
    "heirloom": "ornate focal point, intricate edge accents and graceful silhouette",
    "frontier": "rugged proportions, strong angular forms and earthy tones",
    "ancient": "timeworn irregular outline, chipped edges and muted hues",
    "village": "humble compact proportions, rounded forms and bright accents",
    "festival": "lively asymmetric silhouette, playful rhythmic accents and saturated highlights",
}


def plan(seed: int) -> Iterator[dict]:
    """Stable IDs and shard assignments; seed changes the order and image seed."""
    rows = []
    for category, names in SUBJECTS.items():
        subjects = names.strip().replace("\n", "").split(",")
        if len(set(subjects)) != 25:
            raise ValueError(category)
        for subject in subjects:
            for style, art in STYLES.items():
                for variant, detail in VARIANTS.items():
                    key = "-".join([style, variant, subject.replace(" ", "-")])
                    value = sha256(f"{seed}:{key}".encode()).digest()
                    rows.append(
                        {
                            "id": key,
                            "name": f"{variant} {subject}".title(),
                            "style": style,
                            "category": category,
                            "seed": int.from_bytes(value[:4], "big"),
                            "prompt": f"One original stylized fantasy {subject}, {detail}. "
                            f"Use the palette of {art}, adapting colors to the subject, not adding scenery. "
                            "Readable low-poly forms, hand-painted materials, chunky details, "
                            "solid connected construction. Entire object centered on pure white "
                            "background, ample margin, three-quarter front view from slightly above, "
                            "even diffuse lighting, no shadows, no ground plane, no text, no logos, "
                            "no people, no additional objects. Reference for single-image 3D reconstruction.",
                        }
                    )
    yield from sorted(rows, key=lambda row: (row["seed"], row["id"]))
