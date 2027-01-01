# Zoho AppSail deployment

From the backend directory, run:

```powershell
python deployment\package.py
```

Python 3.10+, Node.js 20.19+ and npm are required. The script installs locked
production dependencies for Linux x64 in a temporary directory, builds and
verifies a timestamped ZIP here, and prints its path. To choose another
nonexistent output file, pass `--output path\to\file.zip`. Existing files are
never overwritten. The script does not deploy the ZIP or run migrations.
Dependency install scripts are disabled; review the packager if a new dependency
requires an install-time build.

Run the packaging checks with `python -m unittest discover -s deployment -p test_package.py`.

Upload the ZIP to the appropriate AppSail deployment and use
`node src/server.js` as its startup command. Configure all production variables
in Catalyst; `.env` files are never included.

**Keep this ZIP private:** it contains the existing `keys/private.pem` signing
key and its public key. Both files must exist. Never commit or share the ZIP.
The archive contains the listed runtime source directories; update the script
if the application starts requiring other top-level files.
