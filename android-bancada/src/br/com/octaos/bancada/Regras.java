package br.com.octaos.bancada;

import java.net.URI;
import java.util.Locale;

// Regras do aplicativo da bancada, sem nada do Android, para poderem ser conferidas
// no computador (teste/ConferirRegras.java).
public final class Regras {
  public static final String INICIO = "https://www.octaos.com.br/bancada";

  // Recarga diária: é assim que as mudanças do sistema chegam a um aplicativo que nunca fecha
  public static final long RECARGA_MS = 24L * 60 * 60 * 1000;
  // Só recarrega com o aparelho parado, para não apagar o que está sendo digitado
  public static final long PARADO_MS = 10L * 60 * 1000;
  // Sem conexão, tenta de novo sozinho
  public static final long NOVA_TENTATIVA_MS = 15L * 1000;

  public enum Destino { PERMITIR, VOLTAR_AO_INICIO, BLOQUEAR }

  private Regras() {}

  // O aplicativo só mostra a bancada e o login do sistema. Outra tela do sistema volta
  // para a bancada; qualquer outro endereço não abre.
  public static Destino destino(String url) {
    if (url == null) return Destino.BLOQUEAR;
    URI u;
    try { u = new URI(url.trim()).normalize(); } catch (Exception e) { return Destino.BLOQUEAR; }

    if (!"https".equalsIgnoreCase(u.getScheme())) return Destino.BLOQUEAR;
    // Usuário no endereço ("sistema@outro-site") e porta diferente são sinais de endereço forjado
    if (u.getRawUserInfo() != null || u.getPort() != -1) return Destino.BLOQUEAR;
    String host = u.getHost();
    if (host == null) return Destino.BLOQUEAR;
    host = host.toLowerCase(Locale.ROOT);
    if (!host.equals("www.octaos.com.br") && !host.equals("octaos.com.br")) return Destino.BLOQUEAR;

    String caminho = u.getPath() == null ? "" : u.getPath();
    if (caminho.equals("/bancada") || caminho.startsWith("/bancada/") || caminho.equals("/login")) return Destino.PERMITIR;
    return Destino.VOLTAR_AO_INICIO;
  }

  // Erro do servidor (5xx) na página principal: vale a mesma tela de nova tentativa da falta de conexão
  public static boolean erroDeServidor(int statusHttp) {
    return statusHttp >= 500 && statusHttp <= 599;
  }

  public static boolean horaDeRecarregar(long agora, long ultimaCarga, long ultimoToque) {
    return agora - ultimaCarga >= RECARGA_MS && agora - ultimoToque >= PARADO_MS;
  }
}
