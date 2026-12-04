/** harns-voice in unit tests: Hex answers, and says nothing unless a test says so. */
export const HarnsVoice = {
  answerer: jest.fn(() => "hex"),
  listen: jest.fn(async () => null),
};
