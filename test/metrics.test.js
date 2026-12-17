const {
  AuthMethod,
  MetricsRequestHandler,
  MetricsResponseHandler,
} = require("../src/metrics")
const samples = require("./sample_metrics.json")

function requestFromSample(sample) {
  const request = new MetricsRequestHandler(
    sample.serial_number,
    sample.data_format,
    sample.key,
    sample.auth_method
  )
  if (sample.timestamp) request.setTimestamp(sample.timestamp)
  if (sample.request_count) request.setRequestCount(sample.request_count)
  request.setData(sample.data)
  request.setHistoricalData(sample.historical_data)
  return request
}

// Examples from the OpenPAYGO Metrics specification:
// https://github.com/openpaygo/metrics/blob/main/Specifications.md
const secretKey = "bc41ec9530f6dac86b1a29ab82edc5fb"
const serialNumber = "A111222"
const timestamp = 1611583070
const requestCount = 5

const dataFormat = {
  id: 12,
  data_order: ["token_count", "tampered", "firmware_version"],
  historical_data_interval: -60,
  historical_data_order: [
    "panel_voltage",
    "battery_voltage",
    "panel_current",
    "battery_current",
    "usb_load_1_current",
    "usb_load_2_current",
    "overload_alert",
    "timestamp",
  ],
}

const data = { token_count: 13, tampered: false, firmware_version: "1.14.2" }
const historicalData = [
  {
    panel_voltage: 17.5,
    battery_voltage: 12.5,
    panel_current: 2.2,
    battery_current: 3.2,
  },
  {
    panel_voltage: 15.7,
    battery_voltage: 12.6,
    panel_current: 2.2,
    battery_current: 3.2,
    usb_load_1_current: 0.7,
  },
]

function makeRequest({ format = dataFormat, key, authMethod } = {}) {
  const request = new MetricsRequestHandler(
    serialNumber,
    format,
    key,
    authMethod
  )
  request.setTimestamp(timestamp)
  request.setRequestCount(requestCount)
  request.setData(data)
  request.setHistoricalData(historicalData)
  return request
}

describe("AuthMethod", () => {
  test("uses the prefixes of the specification", () => {
    expect({ ...AuthMethod }).toEqual({
      SIMPLE_AUTH: "sa",
      TIMESTAMP_AUTH: "ta",
      COUNTER_AUTH: "ca",
      DATA_AUTH: "da",
      RECURSIVE_DATA_AUTH: "ra",
    })
  })
})

describe("MetricsRequestHandler", () => {
  test.each(samples)(
    "simple and condensed request of $serial_number with auth $auth_method",
    (sample) => {
      const request = requestFromSample(sample)
      expect(request.getSimpleRequestObject()).toEqual(sample.simple_request)
      expect(request.getCondensedRequestObject()).toEqual(
        sample.condensed_request
      )
    }
  )

  test("simple request without data has empty data and historical data", () => {
    expect(
      new MetricsRequestHandler(serialNumber).getSimpleRequestObject()
    ).toEqual({ serial_number: serialNumber, data: {}, historical_data: [] })
  })

  test("simple payload is the request as JSON", () => {
    const request = makeRequest()
    expect(JSON.parse(request.getSimpleRequestPayload())).toEqual(
      request.getSimpleRequestObject()
    )
  })

  test("condensed data keeps missing variables as null, except at the end", () => {
    const request = new MetricsRequestHandler(serialNumber, dataFormat)
    request.setData({ token_count: 13, firmware_version: "1.14.2" })
    request.setHistoricalData([{ panel_voltage: 17.5, overload_alert: 1 }])
    const condensed = request.getCondensedRequestObject()
    expect(condensed.d).toEqual([13, null, "1.14.2"])
    expect(condensed.hd).toEqual([[17.5, null, null, null, null, null, 1]])
  })

  test("condensed request needs a data format", () => {
    expect(() =>
      new MetricsRequestHandler(serialNumber).getCondensedRequestObject()
    ).toThrow("No Data Format provided for condensed request")
  })

  test("condensed request needs the order of the data", () => {
    const request = new MetricsRequestHandler(serialNumber, { id: 1 })
    request.setData({ token_count: 13 })
    expect(() => request.getCondensedRequestObject()).toThrow(
      "Data Format does not contain data_order"
    )
  })

  test("condensed request needs the order of the historical data", () => {
    const request = new MetricsRequestHandler(serialNumber, {
      id: 1,
      historical_data_interval: 60,
    })
    request.setHistoricalData([{ panel_voltage: 17.5 }])
    expect(() => request.getCondensedRequestObject()).toThrow(
      "Data Format does not contain historical_data_order"
    )
  })

  test("condensed request refuses variables not in the data format", () => {
    const request = new MetricsRequestHandler(serialNumber, dataFormat)
    request.setData({ token_count: 13, unknown: 1 })
    expect(() => request.getCondensedRequestObject()).toThrow(
      "Additional variables not present in the data format"
    )

    request.setData({})
    request.setHistoricalData([{ unknown: 1 }])
    expect(() => request.getCondensedRequestObject()).toThrow(
      "Additional variables not present in the historical data format"
    )
  })

  test("historical data needs a time if there is no interval", () => {
    const request = new MetricsRequestHandler(serialNumber, { id: 1 })
    expect(() => request.setHistoricalData([{ panel_voltage: 17.5 }])).toThrow(
      "must have a timestamp or relative_time"
    )
    expect(() =>
      request.setHistoricalData([
        { timestamp, panel_voltage: 17.5 },
        { relative_time: 60, panel_voltage: 17.6 },
      ])
    ).not.toThrow()
  })

  describe("auth", () => {
    test("a key given as bytes gives the same signature as in hex", () => {
      const request = makeRequest({
        key: Buffer.from(secretKey, "hex"),
        authMethod: AuthMethod.SIMPLE_AUTH,
      })
      expect(request.getSimpleRequestObject().auth).toBe("sa5eff1e2e59834ce5")
    })

    test("timestamp auth needs a timestamp", () => {
      const request = new MetricsRequestHandler(
        serialNumber,
        null,
        secretKey,
        AuthMethod.TIMESTAMP_AUTH
      )
      expect(() => request.getSimpleRequestObject()).toThrow(
        "Timestamp is required for Timestamp Auth"
      )
    })

    test("counter auth needs a request count", () => {
      const request = new MetricsRequestHandler(
        serialNumber,
        null,
        secretKey,
        AuthMethod.COUNTER_AUTH
      )
      expect(() => request.getSimpleRequestObject()).toThrow(
        "Request Count is required for Counter Auth"
      )
    })

    test("refuses an unknown auth method", () => {
      const request = makeRequest({ key: secretKey, authMethod: "xx" })
      expect(() => request.getSimpleRequestObject()).toThrow(
        "Invalid Authentication Method"
      )
    })

    test("refuses a key that is not 32 hexadecimal characters", () => {
      const request = makeRequest({
        key: "not-a-key",
        authMethod: AuthMethod.SIMPLE_AUTH,
      })
      expect(() => request.getSimpleRequestObject()).toThrow(
        "32 hexadecimal characters"
      )
    })
  })
})

describe("MetricsResponseHandler", () => {
  // Condensed request example of the specification, with a request timestamp
  const condensedPayload = JSON.stringify({
    sn: serialNumber,
    df: 12,
    ts: timestamp,
    d: [13, 0, "1.14.2"],
    hd: [
      [17.5, 12.5, 2.2, 3.2],
      [15.7, 12.6, 2.2, 3.2, 0.7],
      { 7: 1611583055, 6: 1 },
      [15.7, 12.6, 2.2, 3.2, 0.8],
    ],
  })

  test("reads the serial number and data format id", () => {
    const response = new MetricsResponseHandler(condensedPayload)
    expect(response.getDeviceSerial()).toBe(serialNumber)
    expect(response.getDataFormatId()).toBe(12)
    expect(response.dataFormatAvailable()).toBe(false)

    response.setDeviceParameters({ dataFormat })
    expect(response.dataFormatAvailable()).toBe(true)
  })

  test("uses the data format included in the request", () => {
    const { id, ...formatWithoutId } = dataFormat
    const payload = JSON.stringify({
      sn: serialNumber,
      dfo: formatWithoutId,
      d: [13],
    })
    const response = new MetricsResponseHandler(payload)
    expect(response.dataFormatAvailable()).toBe(true)
    expect(response.getTokenCount()).toBe(13)
  })

  test("expands the condensed example into simple metrics", () => {
    const response = new MetricsResponseHandler(condensedPayload, dataFormat)
    expect(response.getSimpleMetrics()).toEqual({
      serial_number: serialNumber,
      data_format_id: 12,
      timestamp,
      data: { token_count: 13, tampered: 0, firmware_version: "1.14.2" },
      historical_data: [
        {
          timestamp,
          panel_voltage: 17.5,
          battery_voltage: 12.5,
          panel_current: 2.2,
          battery_current: 3.2,
        },
        {
          // The interval of -60 seconds applies from the previous one
          timestamp: timestamp - 60,
          panel_voltage: 15.7,
          battery_voltage: 12.6,
          panel_current: 2.2,
          battery_current: 3.2,
          usb_load_1_current: 0.7,
        },
        // Indexes as keys, with its own timestamp
        { timestamp: 1611583055, overload_alert: 1 },
        {
          timestamp: 1611583055 - 60,
          panel_voltage: 15.7,
          battery_voltage: 12.6,
          panel_current: 2.2,
          battery_current: 3.2,
          usb_load_1_current: 0.8,
        },
      ],
    })
  })

  test("historical data of a simple request needs no data format", () => {
    const payload = JSON.stringify({
      serial_number: serialNumber,
      timestamp,
      historical_data: [
        { timestamp: 1611583000, panel_voltage: 17.5 },
        { relative_time: 30, panel_voltage: 17.6 },
      ],
    })
    expect(
      new MetricsResponseHandler(payload).getSimpleMetrics().historical_data
    ).toEqual([
      { timestamp: 1611583000, panel_voltage: 17.5 },
      { timestamp: 1611583030, panel_voltage: 17.6 },
    ])
  })

  test("data collection timestamp is the start of the historical data", () => {
    const payload = JSON.stringify({
      sn: serialNumber,
      ts: timestamp,
      dct: 1611580000,
      hd: [[17.5]],
    })
    const response = new MetricsResponseHandler(payload, dataFormat)
    expect(response.getDataTimestamp()).toBe(1611580000)
    expect(response.getSimpleMetrics().historical_data).toEqual([
      { timestamp: 1611580000, panel_voltage: 17.5 },
    ])
  })

  test("refuses data longer than the data format", () => {
    const payload = JSON.stringify({ sn: serialNumber, d: [13, 0, "1.0", 4] })
    const response = new MetricsResponseHandler(payload, dataFormat)
    expect(() => response.getSimpleMetrics()).toThrow(
      "Additional variables not present in the data format"
    )
  })

  test("condensed data needs a data format", () => {
    const payload = JSON.stringify({ sn: serialNumber, d: [13] })
    expect(() => new MetricsResponseHandler(payload).getTokenCount()).toThrow(
      "Data Format does not contain data_order"
    )
  })

  describe("token answer", () => {
    test.each([
      ["condensed list", { d: [13] }, 13],
      ["simple object", { data: { token_count: 13 } }, 13],
      ["object with condensed keys", { d: { tc: 13 } }, 13],
      ["count of 0", { d: { tc: 0 } }, 0],
      ["no token count", { d: { firmware_version: "1.0" } }, null],
    ])("token count from %s", (_, request, tokenCount) => {
      const payload = JSON.stringify({ sn: serialNumber, ...request })
      const response = new MetricsResponseHandler(payload, dataFormat)
      expect(response.getTokenCount()).toBe(tokenCount)
      expect(response.expectsTokenAnswer()).toBe(tokenCount !== null)
    })

    test("answer contains the tokens", () => {
      const response = new MetricsResponseHandler(condensedPayload, dataFormat)
      response.addTokensToAnswer([111222333, 333444555])
      expect(response.getAnswerDict()).toEqual({ tkl: [111222333, 333444555] })
      expect(response.getAnswerPayload()).toBe('{"tkl":[111222333,333444555]}')
    })
  })

  describe("time answer", () => {
    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(new Date(timestamp * 1000))
    })
    afterEach(() => {
      jest.useRealTimers()
    })

    test("no time requested", () => {
      const response = new MetricsResponseHandler(condensedPayload, dataFormat)
      expect(response.expectsTimeAnswer()).toBe(false)
      expect(() => response.addTimeToAnswer(new Date())).toThrow(
        "No time requested"
      )
    })

    test("active until timestamp", () => {
      const payload = JSON.stringify({ sn: serialNumber, d: { autsr: 1 } })
      const response = new MetricsResponseHandler(payload)
      expect(response.expectsTimeAnswer()).toBe(true)
      response.addTimeToAnswer(new Date(1695394897 * 1000))
      expect(response.getAnswerDict()).toEqual({ auts: 1695394897 })
    })

    test("active until timestamp is 0 without a target", () => {
      const payload = JSON.stringify({ sn: serialNumber, d: { autsr: 1 } })
      const response = new MetricsResponseHandler(payload)
      response.addTimeToAnswer(null)
      expect(response.getAnswerDict()).toEqual({ auts: 0 })
    })

    test("active seconds left", () => {
      const payload = JSON.stringify({ sn: serialNumber, d: { aslr: 1 } })
      const response = new MetricsResponseHandler(payload)
      expect(response.expectsTimeAnswer()).toBe(true)
      response.addTimeToAnswer(new Date((timestamp + 3600) * 1000))
      expect(response.getAnswerDict()).toEqual({ asl: 3600 })
    })

    test("active seconds left is 0 once the time has passed", () => {
      const payload = JSON.stringify({ sn: serialNumber, d: { aslr: 1 } })
      const response = new MetricsResponseHandler(payload)
      response.addTimeToAnswer(new Date((timestamp - 3600) * 1000))
      expect(response.getAnswerDict()).toEqual({ asl: 0 })
    })
  })

  test("answer with settings, new base url and extra data", () => {
    const response = new MetricsResponseHandler(condensedPayload, dataFormat)
    response.addSettingsToAnswer({ power_mode: "high" })
    response.addNewBaseUrlToAnswer("newcloud.paygops.com/metrics")
    response.addExtraDataToAnswer({ sun_prevision_wsqm: "990" })
    expect(response.getAnswerDict()).toEqual({
      st: { power_mode: "high", base_url: "newcloud.paygops.com/metrics" },
      ed: { sun_prevision_wsqm: "990" },
    })
  })

  test("answer is signed with data auth if the secret key is known", () => {
    const response = new MetricsResponseHandler(
      condensedPayload,
      dataFormat,
      secretKey
    )
    response.addTokensToAnswer([1, 2])
    // SipHash-2-4 of serial number + timestamp + token list
    expect(response.getAnswerDict()).toEqual({
      tkl: [1, 2],
      a: "da1fa786772d6d2c41",
    })
  })

  describe("isAuthValid", () => {
    const signedPayload = (authMethod, condensed = false) => {
      const request = makeRequest({ key: secretKey, authMethod })
      return condensed
        ? request.getCondensedRequestPayload()
        : request.getSimpleRequestPayload()
    }

    test.each(
      samples
        .filter((sample) => sample.auth_method)
        .flatMap((sample) => [
          [sample.serial_number, sample.auth_method, "simple", sample],
          [sample.serial_number, sample.auth_method, "condensed", sample],
        ])
    )("accepts the request of %s with auth %s, %s", (_, __, form, sample) => {
      const request = requestFromSample(sample)
      const payload =
        form === "simple"
          ? request.getSimpleRequestPayload()
          : request.getCondensedRequestPayload()
      const response = new MetricsResponseHandler(
        payload,
        sample.data_format,
        sample.key
      )
      expect(response.isAuthValid()).toBe(true)
    })

    test("refuses a request whose data was changed", () => {
      const request = JSON.parse(signedPayload(AuthMethod.DATA_AUTH))
      request.data.token_count = 14
      const response = new MetricsResponseHandler(
        JSON.stringify(request),
        dataFormat,
        secretKey
      )
      expect(response.isAuthValid()).toBe(false)
    })

    test("refuses a request signed with another key", () => {
      const response = new MetricsResponseHandler(
        signedPayload(AuthMethod.DATA_AUTH),
        dataFormat,
        "00000000000000000000000000000000"
      )
      expect(response.isAuthValid()).toBe(false)
    })

    test("refuses a replayed request count", () => {
      const response = new MetricsResponseHandler(
        signedPayload(AuthMethod.COUNTER_AUTH),
        dataFormat,
        secretKey,
        requestCount
      )
      expect(response.isAuthValid()).toBe(false)
    })

    test("refuses a replayed timestamp", () => {
      const response = new MetricsResponseHandler(
        signedPayload(AuthMethod.TIMESTAMP_AUTH),
        dataFormat,
        secretKey,
        null,
        timestamp
      )
      expect(response.isAuthValid()).toBe(false)
    })

    test("refuses a request with neither timestamp nor request count", () => {
      const request = new MetricsRequestHandler(
        serialNumber,
        null,
        secretKey,
        AuthMethod.SIMPLE_AUTH
      )
      const response = new MetricsResponseHandler(
        request.getSimpleRequestPayload(),
        null,
        secretKey
      )
      expect(response.isAuthValid()).toBe(false)
    })

    test("refuses a request without auth", () => {
      const response = new MetricsResponseHandler(
        condensedPayload,
        dataFormat,
        secretKey
      )
      expect(response.isAuthValid()).toBe(false)
    })

    test("needs the secret key", () => {
      const response = new MetricsResponseHandler(
        signedPayload(AuthMethod.DATA_AUTH),
        dataFormat
      )
      expect(() => response.isAuthValid()).toThrow(
        "Secret key is required to check the auth."
      )
    })
  })
})
