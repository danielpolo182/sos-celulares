// Conferência das regras do aplicativo da bancada (navegação permitida e recarga diária).
// Roda no computador, sem Android: o montar.ps1 compila e executa antes de montar o APK.
import br.com.octaos.bancada.Regras;
import br.com.octaos.bancada.Regras.Destino;

public class ConferirRegras {
  static int casos = 0;

  static void igual(Object obtido, Object esperado, String nota) {
    if (obtido != esperado && (obtido == null || !obtido.equals(esperado))) {
      System.err.println("FALHOU: " + nota + " -> esperado " + esperado + ", veio " + obtido);
      System.exit(1);
    }
    casos++;
  }

  public static void main(String[] args) {
    // Telas do aplicativo: a bancada e o login, só no endereço do sistema e só com https
    String[] permitir = {
      "https://www.octaos.com.br/bancada",
      "https://www.octaos.com.br/bancada?x=1",
      "https://www.octaos.com.br/bancada/",
      "https://www.octaos.com.br/bancada#topo",
      "https://www.octaos.com.br/login",
      "https://octaos.com.br/bancada",
      "HTTPS://WWW.OCTAOS.COM.BR/bancada",
    };
    for (String u : permitir) igual(Regras.destino(u), Destino.PERMITIR, u);

    // Outras telas do sistema (o painel, para onde o login leva) voltam para a bancada
    String[] voltar = {
      "https://www.octaos.com.br/dashboard",
      "https://www.octaos.com.br/",
      "https://www.octaos.com.br",
      "https://www.octaos.com.br/bancadaX",
      "https://www.octaos.com.br/os/123",
      "https://www.octaos.com.br/loginX",
      "https://www.octaos.com.br/login/../configuracoes",
    };
    for (String u : voltar) igual(Regras.destino(u), Destino.VOLTAR_AO_INICIO, u);

    // Qualquer outro endereço não abre
    String[] bloquear = {
      "http://www.octaos.com.br/bancada",
      "https://www.octaos.com.br.evil.com/bancada",
      "https://evil.com/bancada",
      "https://www.octaos.com.br@evil.com/bancada",
      "https://evil.com/?https://www.octaos.com.br/bancada",
      "https://www.octaos.com.br:8443/bancada",
      "intent://x#Intent;scheme=https;end",
      "file:///sdcard/a.html",
      "javascript:alert(1)",
      "about:blank",
      "",
      "não é url",
    };
    for (String u : bloquear) igual(Regras.destino(u), Destino.BLOQUEAR, u);
    igual(Regras.destino(null), Destino.BLOQUEAR, "null");

    igual(Regras.INICIO, "https://www.octaos.com.br/bancada", "endereço inicial");
    igual(Regras.destino(Regras.INICIO), Destino.PERMITIR, "o endereço inicial é permitido");

    // Recarga diária: só com a página carregada há mais de um dia e o aparelho parado há 10 minutos
    long h = 60L * 60 * 1000, min = 60L * 1000, agora = 1000L * h;
    igual(Regras.horaDeRecarregar(agora, agora - 25 * h, agora - 11 * min), true, "carga há 25 h, parado há 11 min");
    igual(Regras.horaDeRecarregar(agora, agora - 25 * h, agora - 2 * min), false, "carga há 25 h, mas tocaram há 2 min");
    igual(Regras.horaDeRecarregar(agora, agora - 1 * h, agora - 1 * h), false, "carga há 1 h");
    igual(Regras.horaDeRecarregar(agora, agora - 24 * h, agora - 10 * min), true, "exatamente no limite");

    // Erro do servidor na página principal vira a tela de nova tentativa; 404 e afins não
    igual(Regras.erroDeServidor(500), true, "500");
    igual(Regras.erroDeServidor(502), true, "502");
    igual(Regras.erroDeServidor(504), true, "504");
    igual(Regras.erroDeServidor(599), true, "599");
    igual(Regras.erroDeServidor(200), false, "200");
    igual(Regras.erroDeServidor(307), false, "307");
    igual(Regras.erroDeServidor(404), false, "404");
    igual(Regras.erroDeServidor(600), false, "600");

    System.out.println("regras: " + casos + " casos ok");
  }
}
