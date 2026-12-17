const sample = require("./sample_tokens.json")
const TokenTypes = require("../src/token").TokenTypes
const Encoder = require("../src/token").OpenPAYGOTokenEncoder
const Decoder = require("../src/token").OpenPAYGOTokenDecoder

describe("OpenPAYGOTokenDecoder test", () => {
  // Decode token from sample data
  test("decodeToken", () => {
    const data = sample[0]

    const { value, tokenType, count, updatedCounts } =
      new Decoder().decodeToken({
        token: data.token,
        secretKeyHex: data.key,
        count: data.count,
        usedCounts: [],
        startingCode: data.starting_code,
        restrictedDigitSet: data.restricted_digit_set,
      })

    expect(value).toBeDefined()
    expect(count).toBeDefined()
    expect(updatedCounts).toBeDefined()
    expect(tokenType).toEqual(TokenTypes.ADD_TIME)
  })

  test("decodes ADD_TIME token", () => {
    const data = sample.find(
      (s) =>
        s.token_type === "ADD_TIME" &&
        !s.restricted_digit_set &&
        !s.extended_token
    )
    const decoder = new Decoder()
    const d = decoder.decodeToken({
      token: data.token,
      secretKeyHex: data.key,
      count: data.count,
      usedCounts: [],
      startingCode: data.starting_code,
    })
    expect(d.value).toBe(data.value_raw)
    expect(d.tokenType).toBe(TokenTypes.ADD_TIME)
    expect(d.count).toBe(data.new_count)
    // With no usedCounts, all counts up to `count` are considered used
    expect(d.updatedCounts).toEqual([0, 1, data.new_count])
  })

  test("rejects replayed ADD_TIME token", () => {
    const data = sample.find(
      (s) =>
        s.token_type === "ADD_TIME" &&
        !s.restricted_digit_set &&
        !s.extended_token
    )
    const decoder = new Decoder()

    // First decode — should succeed
    const d1 = decoder.decodeToken({
      token: data.token,
      secretKeyHex: data.key,
      count: data.count,
      usedCounts: [],
      startingCode: data.starting_code,
    })
    expect(d1.tokenType).toBe(TokenTypes.ADD_TIME)

    // Second decode (replay) — should return ALREADY_USED
    const d2 = decoder.decodeToken({
      token: data.token,
      secretKeyHex: data.key,
      count: d1.count,
      usedCounts: d1.updatedCounts,
      startingCode: data.starting_code,
    })
    expect(d2.tokenType).toBe(TokenTypes.ALREADY_USED)
    expect(d2.value).toBeUndefined()
  })

  test("decodes DISABLE_PAYG token with correct tokenType", () => {
    const data = sample.find(
      (s) =>
        s.token_type === "DISABLE_PAYG" &&
        !s.restricted_digit_set &&
        !s.extended_token
    )
    const decoder = new Decoder()
    const d = decoder.decodeToken({
      token: data.token,
      secretKeyHex: data.key,
      count: data.count,
      usedCounts: [],
      startingCode: data.starting_code,
    })
    expect(d.tokenType).toBe(TokenTypes.DISABLE_PAYG)
    expect(d.value).toBe(998)
  })

  test("decodes SET_TIME token correctly", () => {
    const data = sample.find(
      (s) =>
        s.token_type === "SET_TIME" &&
        !s.restricted_digit_set &&
        !s.extended_token
    )
    const decoder = new Decoder()
    const d = decoder.decodeToken({
      token: data.token,
      secretKeyHex: data.key,
      count: data.count,
      usedCounts: [],
      startingCode: data.starting_code,
    })
    expect(d.tokenType).toBe(TokenTypes.SET_TIME)
    expect(d.value).toBe(data.value_raw)
    expect(d.count).toBe(data.new_count)
  })

  test("decodes COUNTER_SYNC token correctly", () => {
    const data = sample.find(
      (s) =>
        s.token_type === "COUNTER_SYNC" &&
        !s.restricted_digit_set &&
        !s.extended_token
    )
    const decoder = new Decoder()
    const d = decoder.decodeToken({
      token: data.token,
      secretKeyHex: data.key,
      count: data.count,
      usedCounts: [],
      startingCode: data.starting_code,
    })
    expect(d.tokenType).toBe(TokenTypes.COUNTER_SYNC)
    expect(d.value).toBe(999)
  })

  test("rejects invalid token", () => {
    const data = sample[0]
    const decoder = new Decoder()
    const d = decoder.decodeToken({
      token: "000000000",
      secretKeyHex: data.key,
      count: data.count,
      usedCounts: [],
      startingCode: data.starting_code,
    })
    expect(d.tokenType).toBe(TokenTypes.INVALID)
    expect(d.value).toBeUndefined()
  })

  test("updatedCounts accumulates across multiple tokens", () => {
    const sampleData = sample[0]
    const encoder = new Encoder()
    const decoder = new Decoder()

    const g1 = encoder.generateToken({
      secretKeyHex: sampleData.key,
      startingCode: sampleData.starting_code,
      count: 1,
      value: 10,
      tokenType: TokenTypes.ADD_TIME,
    })
    const d1 = decoder.decodeToken({
      token: String(g1.finalToken),
      secretKeyHex: sampleData.key,
      startingCode: sampleData.starting_code,
      count: 1,
      usedCounts: [],
    })

    const g2 = encoder.generateToken({
      secretKeyHex: sampleData.key,
      startingCode: sampleData.starting_code,
      count: g1.newCount,
      value: 20,
      tokenType: TokenTypes.ADD_TIME,
    })
    const d2 = decoder.decodeToken({
      token: String(g2.finalToken),
      secretKeyHex: sampleData.key,
      startingCode: sampleData.starting_code,
      count: d1.count,
      usedCounts: d1.updatedCounts,
    })

    expect(d2.updatedCounts).toBeDefined()
    expect(Array.isArray(d2.updatedCounts)).toBe(true)
    expect(d2.updatedCounts.length).toBeGreaterThan(0)
  })

  describe("already used ADD_TIME token without usedCounts", () => {
    const secretKeyHex = "bc41ec9530f6dac86b1a29ab82edc5fb"
    // The device has already used the token at count 50
    const { finalToken, newCount } = new Encoder().generateToken({
      secretKeyHex,
      count: 49,
      value: 5,
      tokenType: TokenTypes.ADD_TIME,
    })

    test.each([
      ["missing", undefined],
      ["empty", []],
    ])("is refused when usedCounts is %s", (_, usedCounts) => {
      const d = new Decoder().decodeToken({
        token: String(finalToken),
        secretKeyHex,
        count: newCount,
        usedCounts,
      })
      expect(d.tokenType).toBe(TokenTypes.ALREADY_USED)
      expect(d.value).toBeUndefined()
    })

    test("older tokens are refused, newer ones are tracked from count", () => {
      const decoder = new Decoder()
      const older = new Encoder().generateToken({
        secretKeyHex,
        count: 45,
        value: 3,
        tokenType: TokenTypes.ADD_TIME,
      })
      expect(
        decoder.decodeToken({
          token: String(older.finalToken),
          secretKeyHex,
          count: newCount,
        }).tokenType
      ).toBe(TokenTypes.ALREADY_USED)

      const newer = new Encoder().generateToken({
        secretKeyHex,
        count: newCount,
        value: 7,
        tokenType: TokenTypes.ADD_TIME,
      })
      const d = decoder.decodeToken({
        token: String(newer.finalToken),
        secretKeyHex,
        count: newCount,
      })
      expect(d.tokenType).toBe(TokenTypes.ADD_TIME)
      expect(d.value).toBe(7)
      expect(d.count).toBe(newer.newCount)
      // The window moves up to the new count: counts up to newCount stay used,
      // and the new one is added
      const bottom = newer.newCount - 16
      expect(d.updatedCounts).toEqual([
        ...Array.from({ length: newCount - bottom + 1 }, (_, i) => bottom + i),
        newer.newCount,
      ])
    })
  })

  describe("overridden limits are applied", () => {
    const secretKeyHex = "bc41ec9530f6dac86b1a29ab82edc5fb"
    const older = new Encoder().generateToken({
      secretKeyHex,
      count: 47,
      value: 5,
      tokenType: TokenTypes.ADD_TIME,
    })

    test("default MAX_UNUSED_OLDER_TOKENS accepts an unused older ADD_TIME token", () => {
      const d = new Decoder().decodeToken({
        token: String(older.finalToken),
        secretKeyHex,
        count: 50,
        usedCounts: [50],
      })
      expect(d.tokenType).toBe(TokenTypes.ADD_TIME)
      expect(d.count).toBe(older.newCount)
    })

    test("MAX_UNUSED_OLDER_TOKENS = 0 refuses older ADD_TIME tokens", () => {
      class StrictDecoder extends Decoder {
        static MAX_UNUSED_OLDER_TOKENS = 0
      }
      const d = new StrictDecoder().decodeToken({
        token: String(older.finalToken),
        secretKeyHex,
        count: 50,
        usedCounts: [50],
      })
      expect(d.tokenType).toBe(TokenTypes.ALREADY_USED)
    })

    test("lower MAX_TOKEN_JUMP refuses tokens further ahead", () => {
      class ShortJumpDecoder extends Decoder {
        static MAX_TOKEN_JUMP = 4
      }
      const ahead = new Encoder().generateToken({
        secretKeyHex,
        count: 59,
        value: 5,
        tokenType: TokenTypes.ADD_TIME,
      })
      const args = { token: String(ahead.finalToken), secretKeyHex, count: 50 }
      expect(new Decoder().decodeToken(args).tokenType).toBe(
        TokenTypes.ADD_TIME
      )
      expect(new ShortJumpDecoder().decodeToken(args).tokenType).toBe(
        TokenTypes.INVALID
      )
    })
  })
})
