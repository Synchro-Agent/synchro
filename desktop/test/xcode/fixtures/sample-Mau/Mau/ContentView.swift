import SwiftUI

struct Counter { var n = 0; mutating func up() { n += 1 } }

struct ContentView: View {
  @State private var c = Counter()
  @State private var name = ""
  var body: some View {
    VStack(spacing: 24) {
      Text("Số đếm: \(c.n)")
      Button("Tăng") { c.up() }.accessibilityIdentifier("up")
      TextField("Tên", text: $name).textFieldStyle(.roundedBorder).accessibilityIdentifier("name")
    }.padding()
  }
}
