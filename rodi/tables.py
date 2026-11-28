"""Standard ETRTO tables for sidewall markings."""

# Load index -> max load per tyre in kg
LOAD_INDEX_KG = {
    60: 250, 61: 257, 62: 265, 63: 272, 64: 280, 65: 290, 66: 300, 67: 307, 68: 315, 69: 325,
    70: 335, 71: 345, 72: 355, 73: 365, 74: 375, 75: 387, 76: 400, 77: 412, 78: 425, 79: 437,
    80: 450, 81: 462, 82: 475, 83: 487, 84: 500, 85: 515, 86: 530, 87: 545, 88: 560, 89: 580,
    90: 600, 91: 615, 92: 630, 93: 650, 94: 670, 95: 690, 96: 710, 97: 730, 98: 750, 99: 775,
    100: 800, 101: 825, 102: 850, 103: 875, 104: 900, 105: 925, 106: 950, 107: 975, 108: 1000,
    109: 1030, 110: 1060, 111: 1090, 112: 1120, 113: 1150, 114: 1180, 115: 1215, 116: 1250,
    117: 1285, 118: 1320, 119: 1360, 120: 1400, 121: 1450, 122: 1500, 123: 1550, 124: 1600,
    125: 1650, 126: 1700, 127: 1750, 128: 1800, 129: 1850, 130: 1900,
    131: 1950, 132: 2000, 133: 2060, 134: 2120, 135: 2180, 136: 2240, 137: 2300, 138: 2360, 139: 2430,
    140: 2500, 141: 2575, 142: 2650, 143: 2725, 144: 2800, 145: 2900, 146: 3000, 147: 3075, 148: 3150,
    149: 3250, 150: 3350,
}
LOAD_INDEX_KG.update({50: 190, 51: 195, 52: 200, 53: 206, 54: 212, 55: 218, 56: 224, 57: 230, 58: 236, 59: 243})

# Speed symbol -> max speed in km/h
SPEED_KMH = {
    "B": 50, "C": 60, "D": 65, "E": 70, "F": 80, "G": 90,
    "J": 100, "K": 110, "L": 120, "M": 130, "N": 140, "P": 150, "Q": 160, "R": 170,
    "S": 180, "T": 190, "U": 200, "H": 210, "V": 240, "W": 270, "Y": 300,
}

BRANDS = [
    "Michelin", "Bridgestone", "Continental", "Pirelli", "Goodyear", "Dunlop", "Hankook", "Kumho",
    "Nexen", "Firestone", "Falken", "Yokohama", "Toyo", "BFGoodrich", "Kleber", "Uniroyal",
    "Nokian", "Barum", "Semperit", "Fulda", "Vredestein", "General", "Cooper", "Maxxis", "Nankang",
    "Sava", "Debica", "Kormoran", "Tigar", "Laufenn", "Riken", "Linglong", "Sailun", "Triangle",
    "Westlake", "Goodride", "Imperial", "Minerva", "Hifly", "Rotalla", "Lassa", "Petlas",
    "Marshal", "Matador", "Avon", "Firemax", "Kenda", "GT Radial", "Giti", "Landsail", "Davanti",
    "Infinity", "Tracmax", "Aptany",
]
