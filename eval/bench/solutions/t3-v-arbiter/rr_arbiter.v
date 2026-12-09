module rr_arbiter #(parameter N = 4) (
  input  wire         clk,
  input  wire         rst,
  input  wire [N-1:0] req,
  output reg  [N-1:0] grant
);

  // The index of the last grant. N-1 after a reset, so the first search starts at index 0.
  integer last;
  integer i;
  integer index;
  reg found;

  always @(posedge clk) begin
    grant <= {N{1'b0}};
    if (rst) begin
      last <= N - 1;
    end else begin
      found = 1'b0;
      for (i = 1; i <= N; i = i + 1) begin
        index = (last + i) % N;
        if (!found && req[index]) begin
          found = 1'b1;
          grant[index] <= 1'b1;
          last <= index;
        end
      end
    end
  end

endmodule
