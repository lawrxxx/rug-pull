/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/rug_pull.json`.
 */
export type RugPull = {
  "address": "9bnJSjBsJ2166UCNPodqApS2fz4hoYZ6JJQkZBb6KrqZ",
  "metadata": {
    "name": "rugPull",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Rug Pull: social deduction on MagicBlock ephemeral rollups"
  },
  "instructions": [
    {
      "name": "abort",
      "docs": [
        "ER: end a stalled game with a refund. Anyone may call it once the game",
        "has made no progress for STUCK_SECS (VRF never answered, or nobody",
        "resolved the vote). Follow with `settle` and `payout`."
      ],
      "discriminator": [
        73,
        205,
        102,
        177,
        241,
        200,
        145,
        80
      ],
      "accounts": [
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "signer",
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "assignRoles",
      "docs": [
        "VRF callback: pick the dev and hand out the first hints."
      ],
      "discriminator": [
        55,
        227,
        97,
        221,
        175,
        205,
        197,
        179
      ],
      "accounts": [
        {
          "name": "vrfProgramIdentity",
          "docs": [
            "Scoped VRF identity PDA, bound to this program. Its presence as a signer proves",
            "the callback was issued by the VRF program for this program."
          ],
          "signer": true
        },
        {
          "name": "lobby",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "randomness",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "begin",
      "docs": [
        "Kick off the game on the ER: request VRF for role assignment.",
        "Remaining accounts: every seat, in order."
      ],
      "discriminator": [
        35,
        150,
        31,
        42,
        98,
        141,
        116,
        108
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "oracleQueue",
          "writable": true
        },
        {
          "name": "programIdentity",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  100,
                  101,
                  110,
                  116,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "vrfProgram",
          "address": "Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz"
        },
        {
          "name": "slotHashes",
          "address": "SysvarS1otHashes111111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "clientSeed",
          "type": "u8"
        }
      ]
    },
    {
      "name": "cancel",
      "docs": [
        "Base layer: call off a game that never got going. The host may cancel",
        "an open lobby at any time; anyone may after LOBBY_TIMEOUT_SECS, also",
        "when it was started but never delegated. Follow with `payout`, which",
        "refunds every stake."
      ],
      "discriminator": [
        232,
        219,
        223,
        41,
        219,
        236,
        220,
        190
      ],
      "accounts": [
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "hostSeat",
          "docs": [
            "The host's seat, so the host's burner key may cancel too."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  97,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              },
              {
                "kind": "account",
                "path": "lobby.host",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "signer",
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "closeGame",
      "docs": [
        "Base layer: reclaim rent once a game is paid and the grace period is",
        "over. Lobby rent goes to the host, each seat's to its player.",
        "Remaining accounts: (seat, player wallet) pairs, in seat order."
      ],
      "discriminator": [
        237,
        236,
        157,
        201,
        253,
        20,
        248,
        67
      ],
      "accounts": [
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "host",
          "writable": true
        },
        {
          "name": "signer",
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "delegatePda",
      "docs": [
        "Delegate the lobby or a seat to the (private) ER validator."
      ],
      "discriminator": [
        248,
        217,
        193,
        46,
        124,
        191,
        64,
        135
      ],
      "accounts": [
        {
          "name": "bufferPda",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "pda"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                127,
                198,
                118,
                242,
                201,
                230,
                183,
                122,
                120,
                2,
                253,
                105,
                115,
                187,
                104,
                155,
                16,
                81,
                85,
                125,
                229,
                233,
                21,
                28,
                224,
                28,
                100,
                90,
                207,
                209,
                17,
                196
              ]
            }
          }
        },
        {
          "name": "delegationRecordPda",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "pda"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "delegationMetadataPda",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110,
                  45,
                  109,
                  101,
                  116,
                  97,
                  100,
                  97,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "pda"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "pda",
          "writable": true
        },
        {
          "name": "lobby",
          "docs": [
            "the game's lobby PDA (same as `pda` when delegating the lobby);",
            "key, owner and discriminator are checked in the handler"
          ]
        },
        {
          "name": "payer",
          "signer": true
        },
        {
          "name": "validator",
          "optional": true
        },
        {
          "name": "ownerProgram",
          "address": "9bnJSjBsJ2166UCNPodqApS2fz4hoYZ6JJQkZBb6KrqZ"
        },
        {
          "name": "delegationProgram",
          "address": "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "accountType",
          "type": {
            "defined": {
              "name": "accountType"
            }
          }
        }
      ]
    },
    {
      "name": "initPermission",
      "docs": [
        "Create the ephemeral permission for a delegated account. Members are",
        "derived on-chain, never passed in: the lobby is public, a seat is",
        "readable only by its player wallet and burner key."
      ],
      "discriminator": [
        66,
        14,
        153,
        250,
        187,
        36,
        179,
        236
      ],
      "accounts": [
        {
          "name": "permissionedAccount",
          "writable": true
        },
        {
          "name": "permission",
          "writable": true
        },
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "permissionProgram",
          "address": "ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1"
        },
        {
          "name": "ephemeralVault",
          "writable": true,
          "address": "MagicVau1t999999999999999999999999999999999"
        },
        {
          "name": "magicProgram",
          "address": "Magic11111111111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "accountType",
          "type": {
            "defined": {
              "name": "accountType"
            }
          }
        }
      ]
    },
    {
      "name": "join",
      "docs": [
        "Join a lobby. The first join creates it and makes the caller host.",
        "`stake` is only read on creation (0 = free mode); later joiners match it."
      ],
      "discriminator": [
        206,
        55,
        2,
        106,
        113,
        220,
        17,
        163
      ],
      "accounts": [
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "arg",
                "path": "lobbyId"
              }
            ]
          }
        },
        {
          "name": "seat",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  97,
                  116
                ]
              },
              {
                "kind": "arg",
                "path": "lobbyId"
              },
              {
                "kind": "account",
                "path": "player"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "arg",
                "path": "lobbyId"
              }
            ]
          }
        },
        {
          "name": "burner",
          "writable": true
        },
        {
          "name": "player",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "lobbyId",
          "type": "u64"
        },
        {
          "name": "stake",
          "type": "u64"
        },
        {
          "name": "discussSecs",
          "type": "u16"
        },
        {
          "name": "voteSecs",
          "type": "u16"
        },
        {
          "name": "burnerKey",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "panic",
      "docs": [
        "PANIC SELL: vote to end discussion early. Once more than half of the",
        "alive players have panicked, voting opens immediately."
      ],
      "discriminator": [
        53,
        209,
        63,
        219,
        113,
        108,
        125,
        195
      ],
      "accounts": [
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "seat",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  97,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              },
              {
                "kind": "account",
                "path": "seat.player",
                "account": "seat"
              }
            ]
          }
        },
        {
          "name": "signer",
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "payout",
      "docs": [
        "Pay out once the game is back on Solana. Remaining accounts: every",
        "player wallet, in seat order. 5% fee to FEE_WALLET; dev takes the rest,",
        "or surviving holders split it. Free mode just marks the game paid."
      ],
      "discriminator": [
        149,
        140,
        194,
        236,
        174,
        189,
        6,
        239
      ],
      "accounts": [
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "feeWallet",
          "writable": true,
          "address": "6jfeSTWikUNRPZtepQqtFyWXyGbFqbuxC9m8rb7tQw9o"
        },
        {
          "name": "payer",
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "processUndelegation",
      "discriminator": [
        196,
        28,
        41,
        206,
        48,
        37,
        51,
        167
      ],
      "accounts": [
        {
          "name": "baseAccount",
          "writable": true
        },
        {
          "name": "buffer",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  110,
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  101,
                  45,
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "baseAccount"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                181,
                183,
                0,
                225,
                242,
                87,
                58,
                192,
                204,
                6,
                34,
                1,
                52,
                74,
                207,
                151,
                184,
                53,
                6,
                235,
                140,
                229,
                25,
                152,
                204,
                98,
                126,
                24,
                147,
                128,
                167,
                62
              ]
            }
          }
        },
        {
          "name": "payer",
          "writable": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "accountSeeds",
          "type": {
            "vec": "bytes"
          }
        }
      ]
    },
    {
      "name": "resolve",
      "docs": [
        "Anyone in the game can force resolution after the vote deadline."
      ],
      "discriminator": [
        246,
        150,
        236,
        206,
        108,
        63,
        58,
        10
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "oracleQueue",
          "writable": true
        },
        {
          "name": "programIdentity",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  100,
                  101,
                  110,
                  116,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "vrfProgram",
          "address": "Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz"
        },
        {
          "name": "slotHashes",
          "address": "SysvarS1otHashes111111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "clientSeed",
          "type": "u8"
        }
      ]
    },
    {
      "name": "resolveRound",
      "docs": [
        "VRF callback: tally, break ties, eliminate, check win, next hints."
      ],
      "discriminator": [
        165,
        114,
        237,
        158,
        1,
        36,
        70,
        254
      ],
      "accounts": [
        {
          "name": "vrfProgramIdentity",
          "docs": [
            "Scoped VRF identity PDA, bound to this program. Its presence as a signer proves",
            "the callback was issued by the VRF program for this program."
          ],
          "signer": true
        },
        {
          "name": "lobby",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "randomness",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "setLook",
      "docs": [
        "Cosmetic: pick your degen's color (low 4 bits), accessory (high 4 bits)",
        "and a nickname. Base layer, lobby phase only. Wallet or burner may sign."
      ],
      "discriminator": [
        180,
        85,
        205,
        95,
        122,
        121,
        110,
        1
      ],
      "accounts": [
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "seat",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  97,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              },
              {
                "kind": "account",
                "path": "seat.player",
                "account": "seat"
              }
            ]
          }
        },
        {
          "name": "signer",
          "signer": true
        }
      ],
      "args": [
        {
          "name": "look",
          "type": "u8"
        },
        {
          "name": "name",
          "type": {
            "array": [
              "u8",
              12
            ]
          }
        }
      ]
    },
    {
      "name": "settle",
      "docs": [
        "Commit the finished game and every seat back to Solana and undelegate.",
        "Remaining accounts: every seat, in order (writable)."
      ],
      "discriminator": [
        175,
        42,
        185,
        87,
        144,
        131,
        102,
        212
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "magicProgram",
          "address": "Magic11111111111111111111111111111111111111"
        },
        {
          "name": "magicContext",
          "writable": true,
          "address": "MagicContext1111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "start",
      "docs": [
        "Host locks the lobby. The client sends `delegate_pda` for the lobby and",
        "every seat right after (same or following transactions)."
      ],
      "discriminator": [
        62,
        15,
        117,
        236,
        47,
        1,
        89,
        139
      ],
      "accounts": [
        {
          "name": "lobby",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  98,
                  98,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "lobby.lobby_id",
                "account": "lobby"
              }
            ]
          }
        },
        {
          "name": "host",
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "vote",
      "docs": [
        "Cast (or change) a sealed vote. Signer may be the player wallet or its",
        "burner key. When the last alive player votes, the round resolves via VRF.",
        "Remaining accounts: every seat, in order (needed for the VRF callback)."
      ],
      "discriminator": [
        227,
        110,
        155,
        23,
        136,
        126,
        172,
        25
      ],
      "accounts": [
        {
          "name": "vrf",
          "accounts": [
            {
              "name": "payer",
              "writable": true,
              "signer": true
            },
            {
              "name": "lobby",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      108,
                      111,
                      98,
                      98,
                      121
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "lobby.lobby_id",
                    "account": "lobby"
                  }
                ]
              }
            },
            {
              "name": "oracleQueue",
              "writable": true
            },
            {
              "name": "programIdentity",
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      105,
                      100,
                      101,
                      110,
                      116,
                      105,
                      116,
                      121
                    ]
                  }
                ]
              }
            },
            {
              "name": "vrfProgram",
              "address": "Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz"
            },
            {
              "name": "slotHashes",
              "address": "SysvarS1otHashes111111111111111111111111111"
            },
            {
              "name": "systemProgram",
              "address": "11111111111111111111111111111111"
            }
          ]
        },
        {
          "name": "signer",
          "docs": [
            "The wallet or its burner key."
          ],
          "signer": true
        },
        {
          "name": "seat",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  97,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vrf.lobby.lobby_id",
                "account": "requestVrf"
              },
              {
                "kind": "account",
                "path": "seat.player",
                "account": "seat"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "target",
          "type": "u8"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "lobby",
      "discriminator": [
        167,
        194,
        217,
        163,
        92,
        92,
        103,
        49
      ]
    },
    {
      "name": "seat",
      "discriminator": [
        90,
        228,
        22,
        90,
        162,
        86,
        173,
        26
      ]
    }
  ],
  "events": [
    {
      "name": "joined",
      "discriminator": [
        16,
        20,
        44,
        48,
        132,
        189,
        68,
        98
      ]
    },
    {
      "name": "paidOut",
      "discriminator": [
        6,
        137,
        209,
        225,
        252,
        53,
        249,
        252
      ]
    },
    {
      "name": "rolesAssigned",
      "discriminator": [
        51,
        56,
        116,
        74,
        85,
        67,
        214,
        72
      ]
    },
    {
      "name": "roundResolved",
      "discriminator": [
        204,
        146,
        253,
        187,
        8,
        61,
        75,
        29
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "wrongPhase",
      "msg": "Wrong game phase for this action"
    },
    {
      "code": 6001,
      "name": "lobbyFull",
      "msg": "Lobby is full"
    },
    {
      "code": 6002,
      "name": "alreadyJoined",
      "msg": "Already in this lobby"
    },
    {
      "code": 6003,
      "name": "notHost",
      "msg": "Only the host can do this"
    },
    {
      "code": 6004,
      "name": "notEnoughPlayers",
      "msg": "Need at least 5 players"
    },
    {
      "code": 6005,
      "name": "notAPlayer",
      "msg": "Not a player in this lobby"
    },
    {
      "code": 6006,
      "name": "notYourSeat",
      "msg": "Not your seat"
    },
    {
      "code": 6007,
      "name": "votingNotOpen",
      "msg": "Voting has not opened yet"
    },
    {
      "code": 6008,
      "name": "eliminated",
      "msg": "You were eliminated"
    },
    {
      "code": 6009,
      "name": "badTarget",
      "msg": "Invalid vote target"
    },
    {
      "code": 6010,
      "name": "tooEarly",
      "msg": "Vote deadline has not passed"
    },
    {
      "code": 6011,
      "name": "wrongSeatAccounts",
      "msg": "Seat accounts missing or out of order"
    },
    {
      "code": 6012,
      "name": "wrongPlayerAccounts",
      "msg": "Player accounts missing or out of order"
    },
    {
      "code": 6013,
      "name": "badSeeds",
      "msg": "Account does not match seeds"
    },
    {
      "code": 6014,
      "name": "stakeMismatch",
      "msg": "Stake does not match the lobby's stake"
    },
    {
      "code": 6015,
      "name": "overflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6016,
      "name": "stakeTooSmall",
      "msg": "Stake must be 0 (free) or at least 0.001 SOL"
    },
    {
      "code": 6017,
      "name": "badValidator",
      "msg": "Games may only be delegated to the MagicBlock TEE validator"
    },
    {
      "code": 6018,
      "name": "permissionMissing",
      "msg": "Every seat needs its private permission before roles are dealt"
    }
  ],
  "types": [
    {
      "name": "accountType",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "lobby",
            "fields": [
              {
                "name": "lobbyId",
                "type": "u64"
              }
            ]
          },
          {
            "name": "seat",
            "fields": [
              {
                "name": "lobbyId",
                "type": "u64"
              },
              {
                "name": "player",
                "type": "pubkey"
              }
            ]
          }
        ]
      }
    },
    {
      "name": "joined",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lobbyId",
            "type": "u64"
          },
          {
            "name": "player",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "lobby",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lobbyId",
            "type": "u64"
          },
          {
            "name": "host",
            "type": "pubkey"
          },
          {
            "name": "stake",
            "type": "u64"
          },
          {
            "name": "discussSecs",
            "type": "u16"
          },
          {
            "name": "voteSecs",
            "type": "u16"
          },
          {
            "name": "players",
            "type": {
              "array": [
                "pubkey",
                8
              ]
            }
          },
          {
            "name": "n",
            "type": "u8"
          },
          {
            "name": "alive",
            "docs": [
              "bitmask of alive seats"
            ],
            "type": "u8"
          },
          {
            "name": "voted",
            "docs": [
              "bitmask of seats that voted this round (who, never whom)"
            ],
            "type": "u8"
          },
          {
            "name": "round",
            "type": "u8"
          },
          {
            "name": "phase",
            "type": "u8"
          },
          {
            "name": "voteOpen",
            "type": "i64"
          },
          {
            "name": "voteClose",
            "type": "i64"
          },
          {
            "name": "lastVotes",
            "docs": [
              "votes of the last resolved round, revealed all at once"
            ],
            "type": {
              "array": [
                "u8",
                8
              ]
            }
          },
          {
            "name": "lastEliminated",
            "type": "u8"
          },
          {
            "name": "roles",
            "docs": [
              "revealed roles: eliminated players as they go, everyone at the end"
            ],
            "type": {
              "array": [
                "u8",
                8
              ]
            }
          },
          {
            "name": "winner",
            "type": "u8"
          },
          {
            "name": "looks",
            "docs": [
              "cosmetic: color (low 4 bits) + accessory (high 4 bits) per seat"
            ],
            "type": {
              "array": [
                "u8",
                8
              ]
            }
          },
          {
            "name": "names",
            "docs": [
              "cosmetic: utf-8 nickname per seat (zero padded)"
            ],
            "type": {
              "array": [
                {
                  "array": [
                    "u8",
                    12
                  ]
                },
                8
              ]
            }
          },
          {
            "name": "panic",
            "docs": [
              "bitmask of alive seats that hit PANIC SELL this round"
            ],
            "type": "u8"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "updatedAt",
            "docs": [
              "last phase change; drives cancel/abort/close timeouts"
            ],
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "paidOut",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lobbyId",
            "type": "u64"
          },
          {
            "name": "share",
            "type": "u64"
          },
          {
            "name": "winners",
            "type": "u8"
          },
          {
            "name": "fee",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "rolesAssigned",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lobbyId",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "roundResolved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lobbyId",
            "type": "u64"
          },
          {
            "name": "eliminated",
            "type": "u8"
          },
          {
            "name": "winner",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "seat",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lobbyId",
            "type": "u64"
          },
          {
            "name": "player",
            "type": "pubkey"
          },
          {
            "name": "burner",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u8"
          },
          {
            "name": "role",
            "type": "u8"
          },
          {
            "name": "vote",
            "type": "u8"
          },
          {
            "name": "hint",
            "docs": [
              "\"player <hint> is NOT the dev\" (the dev's hint is fake)"
            ],
            "type": "u8"
          },
          {
            "name": "hintRound",
            "type": "u8"
          }
        ]
      }
    }
  ]
};
