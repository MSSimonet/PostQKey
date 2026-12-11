# Vectores de prueba externos

Copias sin modificar, comprimidas con `gzip -9 -n`. Las usa [`test/official-vectors.test.ts`](../official-vectors.test.ts).
El SHA-256 es del archivo JSON original (sin comprimir), para poder compararlo con la fuente.

| Archivo | Fuente | Commit | SHA-256 del JSON |
| --- | --- | --- | --- |
| `xwing_test_vectors.json.gz` | [draft-connolly-cfrg-xwing-kem](https://github.com/dconnolly/draft-connolly-cfrg-xwing-kem), `spec/test-vectors.json` | `984c2f7a93b8f8d8f8073ebb53f9f4ce50b5babd` | `409efe197550b22985b4a0419418a0c5f2c2b193426c55bd998399ec8d3e614d` |
| `wycheproof_mlkem_768_test.json.gz` | [C2SP/wycheproof](https://github.com/C2SP/wycheproof), `testvectors_v1/mlkem_768_test.json` | `c0cfeee0654850a5f407628a00381e6e685227cd` | `c59c067ae794c343df575dd90f6f7458f51881b11a22d6e9d8677c8d9ee21e90` |
| `wycheproof_mldsa_65_verify_test.json.gz` | C2SP/wycheproof, `testvectors_v1/mldsa_65_verify_test.json` | ídem | `1ca235f61928421a173a171780beb00264ae9155dc33c52a11e1766cc7979034` |
| `wycheproof_mldsa_65_sign_seed_test.json.gz` | C2SP/wycheproof, `testvectors_v1/mldsa_65_sign_seed_test.json` | ídem | `e26b2bb9ab8d45ed570ba6828c7e40b6fa3e1545bb8bc2c449c77531760133e0` |
| `wycheproof_mldsa_65_sign_noseed_test.json.gz` | C2SP/wycheproof, `testvectors_v1/mldsa_65_sign_noseed_test.json` | ídem | `a83aa58a50bad259d34e0ad626e7eacd095ee7ae80d9717c4cbe1c765edd7223` |
| `wycheproof_ed25519_test.json.gz` | C2SP/wycheproof, `testvectors_v1/ed25519_test.json` | ídem | `ea80ffebac085e21cb9d3e903e7fa2b448d96702da5b31f061d0b83b430b74b3` |
| `wycheproof_x25519_test.json.gz` | C2SP/wycheproof, `testvectors_v1/x25519_test.json` | ídem | `35c3f5231cf25cc640b524d403461deee9e49441d5d915a3a25b2c8ff5adbe7d` |
| `wycheproof_xchacha20_poly1305_test.json.gz` | C2SP/wycheproof, `testvectors_v1/xchacha20_poly1305_test.json` | ídem | `a79de072571b90eb40c3a63ce0c7f75dcb4b62323c8870228e1f61dcc61d63a9` |

Wycheproof se distribuye con licencia Apache 2.0. Los vectores de X-Wing son parte del borrador del IETF.

Para verificar una copia:

```bash
gunzip -c test/vectors/wycheproof_ed25519_test.json.gz | sha256sum
```
