import Testing
@testable import Mau

@Test func tang() { var c = Counter(); c.up(); #expect(c.n == 1) }
@Test func saiCoY() { var c = Counter(); c.up(); #expect(c.n == 2) }
