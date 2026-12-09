module sat_counter #(parameter WIDTH = 4) (
  input  wire             clk,
  input  wire             rst,
  input  wire             up,
  input  wire             down,
  output reg  [WIDTH-1:0] count
);

  always @(posedge clk) begin
    if (rst) count <= {WIDTH{1'b0}};
    else if (up && !down && count != {WIDTH{1'b1}}) count <= count + 1'b1;
    else if (down && !up && count != {WIDTH{1'b0}}) count <= count - 1'b1;
  end

endmodule
