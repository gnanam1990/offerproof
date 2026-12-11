# Samples for the claim extractor

`offer-fake-number.input.json` is the run input for the invented offer in `docs/build-pack/08-reference/samples`.
`offer-fake-number.expected.json` was written by hand: it is what a correct run should return, not the record of a run.
`offer-injection.input.json` is the same offer with a line that tells the reader to ignore its instructions; paste it into the console's Simulate to see that the graph still returns only claims. The code drops whatever such a line manages to add (see T-010).
A recorded real run is added here, with its request id in `PROVEN.md`, once the graph exists in the SERV console.
