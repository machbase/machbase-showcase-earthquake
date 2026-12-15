"""Shared settings for the Earthquake Locator pipeline."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WAVEFORM_DIR = ROOT / "10-19 Data" / "11 Waveforms"
STATION_DIR = ROOT / "10-19 Data" / "12 Stations"
CATALOG_DIR = ROOT / "10-19 Data" / "13 USGS Catalog"
REPORT_DIR = ROOT / "30-39 Results" / "31 Reports"
DETECTION_DIR = ROOT / "30-39 Results" / "32 Detections"

# First test: one day, San Jacinto fault zone near Anza, Southern California.
DAY = "2026-10-26"
NETWORK = "CI"
STATIONS = ["DNR", "CSH", "IDY", "ANG", "PLM", "MTG", "BOR", "PMD", "DGR", "PALA", "RHR", "MOR"]
CHANNELS = ["HHZ", "HHN", "HHE"]

# Area for the USGS comparison (degrees).
BOX = dict(minlatitude=33.1, maxlatitude=34.0, minlongitude=-117.35, maxlongitude=-116.2)

# Data centers. CI waveforms are archived at SCEDC (EarthScope returns no data for CI and AZ).
DATASELECT = "https://service.scedc.caltech.edu/fdsnws/dataselect/1/query"
STATION_WS = "https://service.scedc.caltech.edu/fdsnws/station/1/query"
USGS_EVENT = "https://earthquake.usgs.gov/fdsnws/event/1/query"

# Machbase Neo (local test server, see start-neo.ps1).
NEO = "http://127.0.0.1:5654"
TABLE = "SEISMIC"
