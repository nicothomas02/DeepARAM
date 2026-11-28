"""Patch-day rehearsal (tools/patch-rehearsal/README.md): loaded by Python when this folder is on PYTHONPATH.

Every CommunityDragon request for "latest" (the live client files) is sent to "pbe" instead, so the patch-day
scripts see the test server's build, which is next patch's. Data Dragon (official art and names) has no test-server
copy and stays on the live patch. Nothing here changes a script; unset PYTHONPATH and they behave as usual."""
import os
import urllib.request

_urlopen = urllib.request.urlopen
_LOG = os.environ.get("REHEARSAL_URL_LOG")


def _pbe(url):
    return url.replace("raw.communitydragon.org/latest/", "raw.communitydragon.org/pbe/")


def urlopen(req, *args, **kwargs):
    if isinstance(req, str):
        req = _pbe(req)
        url = req
    else:
        if _pbe(req.full_url) != req.full_url:
            req.full_url = _pbe(req.full_url)
        url = req.full_url
    if _LOG:
        with open(_LOG, "a", encoding="utf-8") as f:
            f.write(url + "\n")
    return _urlopen(req, *args, **kwargs)


urllib.request.urlopen = urlopen
