# Graphs

One folder per SERV Graph: the prompt text split into its steps, the schema of the run input, the schema of the
output, and samples. A graph is created in the SERV console from `prompt.txt` (one console step per `[... step]`
block) and its `gr_` id goes into the environment (`SERV_GRAPH_CLAIMS` for the claim extractor).
The code checks every output against the schema again and never trusts it further than that.
